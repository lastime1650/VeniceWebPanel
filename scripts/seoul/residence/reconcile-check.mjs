// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import * as THREE from 'three';

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      const source = ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:options}).outputText;
      return {format:'module',source,shortCircuit:true};
    }
    return next(url,context);
  }
});
const local = path => readFileSync('public/' + path);
Object.defineProperty(globalThis,'localStorage',{value:{getItem:()=>null}});
globalThis.location={search:''};
globalThis.fetch = async path => {
  if(path.startsWith('/seoul-open-fac/'))return {ok:true,json:()=>JSON.parse(local(path.slice(1)).toString())};
  assert.match(path,/^\/seoul-(bld(-dong)?|ground)\/([-_0-9]+\.bin|index\.json)/);
  const blob = local(path.slice(1).split('?')[0]);
  return {ok:true, arrayBuffer:()=>blob.buffer.slice(blob.byteOffset,blob.byteOffset + blob.byteLength),
    json:()=>JSON.parse(blob.toString())};
};

// Compile the two pure blocker routines with their original loader; leave the rest of the browser scene untouched.
const facText=readFileSync('src/character/world/seoul/hdFacilities.ts','utf8');
const facSlice=facText.match(/const OPEN_FAC_BASE = [^;]+;/)[0]+'\n'+facText.slice(facText.indexOf('type OpenFacRows ='),facText.indexOf('\n}',facText.indexOf('export function hitOpenBlocker'))+2);
const facCode=ts.transpileModule(facSlice,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {openFacBlockersIn,hitOpenBlocker}=await import('data:text/javascript;base64,'+Buffer.from(facCode).toString('base64'));
const blockers=await openFacBlockersIn(1720,-2650,2470,-2100);
assert(blockers.length>0);
const deckStats={structures:[],blockers};
const gateBlockers=await openFacBlockersIn(-4988,-10902,-4740,-10670);
const {lagGateRoofs}=await import('../../../src/character/world/seoul/resolvedEstatesGatesData.ts');
const churchBlockers=await openFacBlockersIn(-4950,-10780,-4920,-10731);
const gateStats={structures:[],blockers:gateBlockers,roofs:lagGateRoofs};
const {rapidChunk, rapidInfoOf, rapidFacade, skylineTile} = await import('../../../src/character/world/seoul/rapidBuildings.ts');
const {FrontageIndex} = await import('../../../src/character/world/seoul/buildingFaces.ts');
const {facadeOf, FACADE, dongNumber} = await import('../../../src/character/world/seoul/facade.ts');
const {extrude} = await import('../../../src/character/world/seoul/rapidExtrusion.ts');
const {BuildingKit} = await import('../../../src/character/world/seoul/buildingKit.ts');
const {refreshNaruteo}=await import('../../../src/character/world/seoul/naruteoBuildingFix.ts');


const {SeoulGround}=await import('../../../src/character/world/seoul/ground.ts');
const data = f => JSON.parse(readFileSync('refs/street-review/bld-'+f+'.json','utf8'));
const {resolveEstateTrim}=await import('../../../src/character/world/seoul/resolvedEstatesFacade.ts');
const {resolveEstates}=await import('../../../src/character/world/seoul/resolvedEstates.ts');
const {resolvedData}=await import('../../../src/character/world/seoul/resolvedEstatesData.ts');
const changed=JSON.parse(readFileSync('refs/residence/reconcile-buildings.json','utf8'));
const expansion=JSON.parse(readFileSync('refs/residence/expansion-corrections.json','utf8'));
const decks=JSON.parse(readFileSync('refs/residence/reconcile-deck.json','utf8'));
const deckBuildings=[...decks.buildings,...decks.updated];
const also=[...deckBuildings.map(b=>b.site),'고덕 온빛채 경로당,피트니스','래미안 원베일리','원베일리 스퀘어','래미안 원페를라','고덕 온빛채',
  '서울대벤처타운역 푸르지오',
  'e편한세상 답십리 아르테포레',
  '영등포자이 디그니티',
  '서울숲아이파크리버포레',
  '인시그니아 반포',
  '힐스테이트 서울숲리버',
  '서울은평뉴타운 디에트르 더 퍼스트',
  '힐스테이트 청량리 메트로블',
  '힐스테이트 남산',
  '잠실래미안아이파크',
  '잠실르엘',
  '휘경자이디센시아',
  '청담르엘',
  '힐스테이트관악센트씨엘',
  '마곡엠밸리17단지',
  '힐스테이트 장승배기역',
  '은평자이더스타',
  '반포르엘2차'];
const inArea=title=>title && (Object.keys(changed.sites).some(x=>title.site.startsWith(x))||also.includes(title.site));
const prior=data('estates');
const fixes={buildings:[...prior.buildings,...changed.buildings],removed:[...prior.removed,
    ...changed.removed,...data('retired').removed.filter(b=>resolvedData[b.key])]};
const imun=JSON.parse(readFileSync('refs/residence/reconcile-imun.json','utf8'));
const {resolveImun}=await import('../../../src/character/world/seoul/resolvedEstatesImun.ts');
also.push(...new Set([...imun.buildings,...imun.updated].map(r=>r.site)));
fixes.buildings.push(...imun.buildings,...imun.updated);
fixes.removed.push(...imun.removed);
const corrected=await skylineTile(imun.key);
for(const r of imun.retained)assert(Number.isFinite(corrected.cx[r.index]));
assert.strictEqual(resolveImun(corrected,imun.digest),corrected);
assert.equal(corrected.n,imun.before+imun.buildings.length);
for(const r of imun.buildings){
  assert.equal(corrected.flags[r.index],r.flags);
  assert.equal(corrected.titles.get(r.index).site,r.site);
}
for(const [n,d]of [[imun.before,'stale'],[imun.before-1,imun.digest]]){
  assert.deepEqual(resolveImun({key:imun.key,n},d),{key:imun.key,n});
}
const commercial=changed.attributes.map(x=>({...x,dong:0}));
const extraRecords=[...expansion.buildings,...expansion.updated].filter(rec=>also.includes(rec.site));
fixes.buildings.push(...commercial,...extraRecords,...deckBuildings);
const summary = {stale:0,unique:0,maxRoofError:0,worstGap:-Infinity,trimInstances:0,labels:[],buildings:[]};
let ground = new SeoulGround();
function H(x,z) {const h=ground.sample(x,z);assert(Number.isFinite(h),[x,z,h].join('/'));return h;}
const area = f => {
  let total=0;
  for(let i=0,j=f.length-2;i<f.length;j=i,i+=2) total += (f[i]*f[j+1]-f[i+1]*f[j]);
  return Math.abs(total)*.5;
};
const shots=JSON.parse(readFileSync('refs/roadview/residence/captures.json','utf8'));
summary.cameras={};
for(const frame of Object.values(shots))for(const n of frame.points){
  if(!(n>=140 && n<=149 || n>=1 && n<=9 || n>=12 && n<=19 || n>=24 && n<=26 || n>=27 && n<=44 || n>=95 && n<=122))continue;
  const x=111320*Math.cos(37.5025*Math.PI/180)*(frame.lon-127.115), z=110574*(37.5025-frame.lat);
  ground=new SeoulGround();
  await ground.ensure(x-40,z-40,x+40,z+40);
  summary.cameras[n]={id:frame.id,x,z,terrain:H(x,z)};
}
ground=new SeoulGround();
await ground.ensure(4800,-6900,5100,-6600);
summary.canopy=[];
summary.structures=[];
for(const u of [-2,1,6,10,14,19])for(const d of [9.4,11.2,17.3]){
 const L=Math.hypot(20.35,3.85), x=4920.55+(-20.35*u+3.85*d)/L,z=-6752.50+(3.85*u+20.35*d)/L;
 summary.canopy.push([u,d,x,z,H(x,z)]);
}
const chunks=new Set(), seen=new Set(), auditedTiles=new Set(), excluded=new Set();
const shape=pts=>Array.from(pts,x=>Math.round(x*20)).join(',');
const hidden=fixes.removed;
assert.equal(hidden.length,new Set(hidden.map(r=>r.key+'#'+r.index)).size);
for (const {key,index,pts} of hidden) {
  const t=await skylineTile(key);
  assert.equal(t.cx[index],Infinity);
  auditedTiles.add(key);
  excluded.add(shape(pts));
  summary.stale++;
}
for (const rec of fixes.buildings) {
  const {key,index,dong,height} = rec;
  const t=await skylineTile(key);
  auditedTiles.add(key);
  assert(t.titles.get(index).dong===dong);
  assert(Math.abs(t.h[index]-height*10)<=.50001);
  if(!rec.pts) {
    const r=t.ringStart[index];
    rec.pts=[];
    for(let v=t.vertStart[r];v<t.vertStart[r+1];v++) rec.pts.push(t.ox+t.verts[v*2]*.05,t.oz+t.verts[v*2+1]*.05);
  }
  if(!dong && rec.unit)rec.site+=' '+rec.unit;
  chunks.add([Math.floor(t.cx[index]/200),Math.floor(t.cz[index]/200)].join(','));
}
// Exercise all 25 owner chunks for each modified SBLD tile, including hidden-only chunks.
const tileCount=auditedTiles.size;
let visible=0;
for(const key of auditedTiles){
  const dummy={key};
  assert.deepEqual(refreshNaruteo(dummy,'stale'),{key});
  assert.deepEqual(resolveEstates(dummy,'stale'),{key});
  const patch=resolvedData[key];
  if(patch)assert.deepEqual(resolveEstates({key,n:patch.before+1},patch.digest),{key,n:patch.before+1});
  const [tx,tz]=key.split('_').map(Number);
  for(let u=0;u<5;u++)for(let v=0;v<5;v++) {
    const rows=await rapidChunk(5*tx+u,5*tz+v);
    assert(rows);
    for(const [pts,h,min,kind,name,colour,levels] of rows){
      const info=rapidInfoOf(pts);
      assert(!excluded.has(shape(pts)));
      if(inArea(info.title))visible++;
    }
  }
}
assert.equal(visible,fixes.buildings.length);
summary.audit={tiles:tileCount,chunks:tileCount*25,ownerChunks:chunks.size,visible,digestChecks:tileCount};
// Each camera and owner chunk is an independent visit. Never carry the 24-tile cache across visits.
for(const chunk of chunks) {
  ground=new SeoulGround();
  const [i,j] = chunk.split(',').map(Number);
  await ground.ensure(i*200-100,j*200-100,i*200+300,j*200+300);
  const rows=await rapidChunk(i,j);
  for(const [pts,h,min,kind,name,colour,levels] of rows) {
    const info=rapidInfoOf(pts);
    if(!inArea(info.title))continue;
    const id=info.title.dong, site=info.title.site;
    const rec=fixes.buildings.find(b=>b.site===site&&b.dong===id&&shape(b.pts)===shape(pts));
    assert(rec,site+' '+id);
    const uid=rec.key+'#'+rec.index;
    assert(!seen.has(uid));
    seen.add(uid);
    assert.equal(pts.length,rec.pts.length);
    assert(pts.every((x,k)=>Math.abs(x-rec.pts[k])<.0001));
    assert.equal(levels,rec.floors);
    assert(Math.abs(rec.height-h)<.05001);
    const Hs=[],profile=[];
    for(let a=0; a<pts.length;a+=2){
      const b=(a+2)%pts.length;
      const dx=pts[b]-pts[a],dz=pts[b+1]-pts[a+1],len=Math.hypot(dx,dz);
      for (const [out,N] of [[Hs,1+Math.floor(len/10)],[profile,1+Math.ceil(len*2)]])
        for(let k=0;k<N;k++)out.push(H(pts[a]+dx*k/N,pts[a+1]+dz*k/N));
    }
    const low=Math.min(...Hs)-.2, mean=Hs.reduce((a,v)=>a+v)/Hs.length, gap=low-Math.min(...profile);
    const rng=()=>.42;
    const fc=rapidFacade(facadeOf(kind,h,min,levels,colour,rng),info);
    const index=new FrontageIndex([],pts[0],pts[1],200);
    const plan=index.plan(pts,[],false);
    const geo=extrude(pts,low,mean+h,fc.tint,rng,fc.fac,min,dongNumber(name),-1,plan,0,H);
    assert(geo);
    for(const mesh of Object.values(geo)) for(const attr of Object.values(mesh.attributes))assert(attr.array.every(Number.isFinite));
    const pos=geo.roof.attributes.position;
    const idx=geo.roof.index.array;
    let roof=0;
    for(let i=0;i<idx.length;i+=3) {
      const [a,b,c]=idx.subarray(i,i+3);
      const y=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-(pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a));
      assert(y>=-.003);
      roof+=.5*y;
    }
    const diff=Math.abs(roof-area(pts))/area(pts);
    assert(diff<.001);
    const nums=geo.walls.attributes.aNum.array.filter(t=>t>0);
    assert(nums.length===0||nums.length===6);
    if(nums.length){
      // Other sessions can assign their own atlas codes and numbers on previously generic towers.
      if(plan.faces.some(f=>f.paint<=-22&&f.paint>=-88||f.paint<=-120&&f.paint>=-139))summary.labels.push(site+' '+id);
      assert(nums.every(n=>n===id));
    }
    const paints=plan.faces.map((f,i)=>[i,f.paint]).filter(([,p])=>p<=-22&&p>=-88||p<=-120&&p>=-139);
    const txt=geo.walls.attributes.aTxt;
    const observed=[];
    for(let i=0;i<txt.count;i+=6)if(txt.getX(i)<=-22)observed.push(txt.getX(i));
    assert.deepEqual(observed,paints.map(([,p])=>p));
    if (!id && (!also.includes(site)||site==='원베일리 스퀘어')) {
      if(!also.includes(site))assert.equal(name,null);
      assert.equal(plan.front,null);
      assert.equal(plan.corner,null);
      assert.equal(paints.length,plan.faces.length);
    }
    const outside=deckBuildings.some(b=>b.site===site);
    const gate3=plan.faces.some(f=>f.paint===-22 && Math.abs(f.x+4932.5)<.035 && Math.abs(f.z+10806.65)<.035);
    const gate=gate3 || plan.faces.some(f=>f.paint===-36 && f.length>9.01 && f.length<9.16);
    const church=plan.faces.some(f=>f.paint===-137);
    const obstacles=church?churchBlockers:gate?gateBlockers:blockers;
    const kit=new BuildingKit(index,(x,z,r)=>(outside||gate||church)&&hitOpenBlocker(obstacles,x,z,r),H,[]);
    kit.add({pts,plan,fc,base:low,top:mean+h,flat:true,levels,year:info.year});
    const batch=kit.build();
    if(batch){
      batch.update(new THREE.Vector3(pts[0],mean+2,pts[1]));
      summary.trimInstances+=batch.mesh.count;
      if(outside||gate||church) {
        const close=batch.mesh.count,transform=new THREE.Matrix4(),boxes=[];
        for(let i=0;i<close;i++) {
          batch.mesh.getMatrixAt(i,transform);
          const m=transform.elements;
          const det=transform.determinant();
          assert(det>0,[uid,'bad scale',det,i,...m].join('/'));
          const center=[m[12],m[13],m[14]];
          const radius=(Math.abs(m[1])+Math.abs(m[5])+Math.abs(m[9]))*.5;
          const floor=m[13]-radius,roof=m[13]+radius;
          const grade=H(m[12],m[14]);
          const yz=[-1,1].flatMap(k=>[-1,1].flatMap(b=>[-1,1].map(j=>new THREE.Vector3(k*.5,b*.5,j*.5).applyMatrix4(transform))));
          const contacts=yz.map(v=>H(v.x,v.z));
          const blocker=yz.some(v=>hitOpenBlocker(obstacles,v.x,v.z,.05));
          const mill=x=>Math.round(1000*x)/1000;
          boxes.push({i,center:center.map(mill),floor:mill(floor),roof:mill(roof),grade:mill(grade),
            ground:contacts.map(mill),corners:yz.map(q=>q.toArray().map(mill)),blocker});
        }
        batch.update(new THREE.Vector3(pts[0]+225,mean+2,pts[1]));
        const mid=batch.mesh.count;
        if(paints.some(([,k])=>k===-81 || k===-83))assert(mid>590,uid+' missing bridge '+mid);
        if(gate){
          console.log(gate3?'GATE 3':'GATE 2,4',site,uid,close,mid);
          assert(mid>(gate3?105:760),plan.faces.map(f=>[f.x,f.z,f.ux,f.uz,f.length,f.paint].join('/')).join('\n'));
        }
        if(church){
          const f=plan.faces.find(f=>f.paint===-137);
          const point=(u,d)=>[f.x+f.ux*u+f.nx*d,f.z+f.uz*u+f.nz*d];
          const deck=[];
          assert(resolveEstateTrim(f,low,mean+h-low,fc.fac[1],(u,y,d,w,dy,dd,color,tilt=0)=>{
            const [x,z]=point(u,d);
            assert([u,y,d,w,dy,dd,tilt].every(Number.isFinite));
            assert(Math.min(w,dy,dd)>0);
            deck.push({u,y,d,w,dy,dd,color,tilt,at:[x,y,z],floor:y-dy*.5,top:y+dy*.5});
          },H));
          const matched=deck.filter(r=>boxes.some(b=>Math.hypot(...b.center.map((v,i)=>v-r.at[i]))<.006));
          const forecourt=deck.slice(0,3);
          const stairs=[[5.2,10],[f.length,f.length+2.35]].map(([u0,u1])=>{
            const u=(u0+u1)/2;
            const surface=H(...point(u,1.56))+.26;
            const beds=deck.filter(b=>Math.abs(b.u-u)<.001 && Math.abs(b.dd-.317)<.01 && b.d>.618);
            assert.equal(beds.length,3);
            assert(Math.abs(beds[0].d+beds[0].dd/2-1.56)<.0001);
            const rise=(beds[2].top-surface)/3;
            assert(rise>0 && rise<.4);
            const heights=beds.map(b=>b.top);
            assert(heights.every((y,i)=>Math.abs(y-surface-(i+1)*rise)<.001));
            assert(Math.abs(beds[2].top-forecourt[0].top)<.001);
            assert(Math.abs(beds[2].d-beds[2].dd/2-forecourt[0].d-forecourt[0].dd/2)<.001);
            const ends=[u0,u1].map(v=>[...point(v,1.56),H(...point(v,1.56))+.26]);
            const ranges=ends.map(q=>heights[0]-q[2]);
            return {u0,u1,ends,walk:surface,rise,heights,endsRise:ranges};
          });
          const east=deck.filter(b=>Math.abs(b.w-2.154)<.0001);
          assert.equal(east.length,23);
          assert(east[0].d+east[0].dd/2>forecourt[0].d-forecourt[0].dd/2);
          assert(east.every((b,i)=>i===0||b.d+b.dd/2>east[i-1].d-east[i-1].dd/2));
          assert(matched.length>deck.length*.975,[uid,'church',deck.length,matched.length].join('/'));
          assert(mid>140,[uid,'church mid',mid].join('/'));
          writeFileSync('refs/residence/reconcile-church.json',JSON.stringify({site,uid,close,mid,blockers:churchBlockers,forecourt,stairs,east: east.length,expected:deck.length,emitted:matched.length,boxes}));
        }else (gate?gateStats:deckStats).structures.push({site,uid,close,mid,boxes});
        console.log(uid,'near/mid',close,mid);
        batch.update(new THREE.Vector3(pts[0],mean+2,pts[1]));
      }
      for (const f of plan.faces.filter(f=>f.paint===-74 || f.paint===-48)) {
        const boxes=[];
        assert(resolveEstateTrim(f,low,mean+h-low,fc.fac[1],(u,y,d,w,H,D,c)=>{
          if(d<.35) return;
          const point=(u,d)=>[f.x+f.ux*u+f.nx*d,f.z+f.uz*u+f.nz*d];
          const [x,z]=point(u,d);
          const corners=[[1,1],[-1,1],[-1,-1],[1,-1]].map(([i,j])=>point(u+i*w*.5,d+j*D*.5));
          const grade=Math.min(...corners.map(([x,z])=>ground.sample(x,z)));
          const floor=y-H*.5, roof=y+H*.5;
          assert([...corners.flat(),x,z,w,H,D,y,grade].every(Number.isFinite));
          assert(w>0 && D>0 && H>0);
          boxes.push({u,d,w,D,x,z,floor,roof,grade,corners});
        }));
        assert(boxes.length>240,[site,id,'missing structure',boxes.length].join('/'));
        const count=batch.mesh.count;
        const m=new THREE.Matrix4();
        const emitted=new Set();
        const a=(x,y,z)=>[Math.round(x*10),Math.round(y*10),Math.round(z*10)].join('/');
        for(let n=0;n<count;n++) {
          batch.mesh.getMatrixAt(n,m);
          const v=m.elements;
          emitted.add(a(v[12],v[13],v[14]));
        }
        const matched=boxes.filter(v=>emitted.has(a(v.x,(v.floor+v.roof)/2,v.z))).length;
        assert(matched>.92*boxes.length,[site,'close',matched,boxes.length].join(' '));
        batch.update(new THREE.Vector3(pts[0]+225,mean+2,pts[1]));
        const mid=batch.mesh.count;
        summary.structures.push({site,id,source:uid,paint:f.paint,style:fc.fac[0],close:count,emitted:matched,mid,boxes});
        console.log(site,id,'boxes',boxes.length,matched,'225m',mid);
        batch.update(new THREE.Vector3(pts[0],mean+2,pts[1]));
      }
      assert(batch.mesh.instanceMatrix.array.every(Number.isFinite));
      batch.update(new THREE.Vector3(pts[0]+700,mean+2,pts[1]));
      assert.equal(batch.mesh.count,0);
      batch.dispose();
    }
    if(church||plan.faces.some(f=>f.paint===-48 || f.paint===-74))assert(batch,'No structure batch '+site+' '+fc.fac[0]);
    geo.walls.dispose();
    geo.roof.dispose();
    summary.buildings.push({id,site,chunk,uid,paints,low,mean,gap,levels,h,maxGround:Math.max(...profile),floor:fc.fac[1]});
    summary.maxRoofError=Math.max(summary.maxRoofError,diff);
    summary.worstGap=Math.max(summary.worstGap,gap);
    if(gap>0)console.log('ground',uid,gap);
  }
}
assert.equal(deckStats.structures.length,deckBuildings.length);
writeFileSync('refs/residence/reconcile-deck-geometry.json',JSON.stringify(deckStats));
assert.equal(gateStats.structures.length,2);
gateStats.structures.sort((a,b)=>b.mid-a.mid);
writeFileSync('refs/residence/reconcile-gate-geometry.json',JSON.stringify(gateStats));
summary.unique=seen.size;
assert.equal(seen.size,fixes.buildings.length);
summary.towers=summary.buildings.filter(r=>r.id>0).length;
summary.matched=summary.buildings.filter(r=>r.paints.length).length;
summary.walls=summary.buildings.reduce((v,r)=>v+r.paints.length,0);
summary.reconciliation=summary.buildings.filter(r=>!also.includes(r.site)).length;
summary.otherEstates=extraRecords.length;
assert.equal(summary.reconciliation,136);
assert.equal(summary.towers,124+extraRecords.filter(x=>x.dong).length+imun.buildings.filter(x=>x.dong).length);
summary.decks=deckBuildings.length;
assert.equal(summary.unique,136+extraRecords.length+deckBuildings.length+imun.buildings.length+imun.updated.length);
assert.deepEqual(summary.labels.sort(),['이문아이파크자이 102','이문아이파크자이 103','이문아이파크자이 104','이문아이파크자이 105',
'이문아이파크자이 106','이문아이파크자이 107','이문아이파크자이 202','이문아이파크자이 203',
'이문아이파크자이 204','이문아이파크자이 205','이문아이파크자이 206','이문아이파크자이 208','래미안 라그란데 101','래미안 라그란데 203','래미안 라그란데 205','래미안 라그란데 206',
  ...[101,102,111,121,201,202,205,208,210,320,419].map(v=>'올림픽파크포레온 '+v),
  '고덕 온빛채 204','고덕 온빛채 205','고덕 온빛채 206',
  '잠실래미안아이파크 102','잠실래미안아이파크 104',
  '서울대벤처타운역 푸르지오 307',
  '영등포자이 디그니티 102',
  '영등포자이 디그니티 103',
  '영등포자이 디그니티 104',
  '힐스테이트 서울숲리버 114',
  '힐스테이트 서울숲리버 115',
  '서울은평뉴타운 디에트르 더 퍼스트 1402',
  '서울은평뉴타운 디에트르 더 퍼스트 1403',
  '서울은평뉴타운 디에트르 더 퍼스트 1408',
  '힐스테이트 청량리 메트로블 101',
  '힐스테이트 청량리 메트로블 102',
  '래미안 원페를라 105','래미안 원페를라 201','래미안 원페를라 204','래미안 원페를라 302','래미안 원베일리 114','래미안 원베일리 115'].sort());
assert(summary.worstGap<=0);
console.log(JSON.stringify({...summary,structures:undefined,canopy:undefined,cameras:undefined,buildings:undefined}));
writeFileSync('refs/residence/reconcile-geometry.json',JSON.stringify(summary,null,2)+'\n');
