// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';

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


const {SeoulGround}=await import('../../../src/character/world/seoul/ground.ts');
const {resolveEstateTrim}=await import('../../../src/character/world/seoul/resolvedEstatesFacade.ts');
const {BAILEY_SQUARE_GLSL}=await import('../../../src/character/world/seoul/resolvedEstatesBailey.ts');
const {IMUN_GLSL}=await import('../../../src/character/world/seoul/resolvedEstatesImunFacade.ts');
const read=p=>JSON.parse(readFileSync('refs/'+p+'.json','utf8'));
const current=read('residence/reconcile-geometry');
const expansion=read('residence/expansion-corrections');
const imun=read('residence/reconcile-imun');
const records=[...expansion.buildings,...expansion.updated,...imun.buildings];
const panos=Object.values(read('roadview/residence/captures'));
const round=x=>Math.round(x*1000)/1000;
const rad=x=>Math.PI*x/180;
const cMap=new Map();
const faces=[];
const marks=[];

const labels=new Map([...BAILEY_SQUARE_GLSL.matchAll(/bCenter=vec2\(([\d.]+),([\d.]+)\);fBox=vec2\([^)]+\);bGlyph=(\d+)\./g)]
  .map(([,u,y,slot])=>[Number(slot),[Number(u),Number(y)]]));
const ipSign=IMUN_GLSL.match(/vec2\(lu,y\)-vec2\(([\d.]+),([\d.]+)\)\)\/fBox\+\.5,105\./);
assert(ipSign);
labels.set(105,ipSign.slice(1).map(Number));
assert.equal(labels.size,5);
const atlas=readFileSync('src/character/world/seoul/residenceLettering.ts','utf8');
for(const [i,label] of ['이비인후과','부동산','통증의학과','피부과','약국'].entries())assert(atlas.includes((105+i)+":'"+label+"'"));

async function camera(point){
  if(cMap.has(point))return cMap.get(point);
  const pano=panos.find(p=>p.points.includes(point));
  const x=(pano.lon-127.115)*111320*Math.cos(rad(37.5025)),z=(37.5025-pano.lat)*110574;
  const ground=new SeoulGround();
  await ground.ensure(x-60,z-60,x+60,z+60);
  const y=ground.sample(x,z)+2.5;
  assert(Number.isFinite(y));
  const record={x,y,z,pano};
  cMap.set(point,record);
  return record;
}
function face(uid,j,paint){
  const meta=current.buildings.find(r=>r.uid===uid);
  const row=records.find(r=>r.key+'#'+r.index===uid);
  assert(row&&meta);
  assert.equal(row.site,meta.site);
  assert.equal(meta.paints.find(([idx])=>idx===j)?.[1],paint);
  const p=row.pts,n=p.length;
  let area=0;
  for(let i=0;i<n;i+=2)area+=p[i]*p[(i+3)%n]-p[(i+2)%n]*p[i+1];
  const a=area>0?j*2:(j*2+2)%n,b=area>0?(j*2+2)%n:j*2;
  const x=p[a],z=p[a+1],L=Math.hypot(p[b]-x,p[b+1]-z);
  const uX=(p[b]-x)/L,uZ=(p[b+1]-z)/L;
  const boxes=[];
  const H=meta.mean+meta.h-meta.low;
  const emitted=resolveEstateTrim({paint,length:L},meta.low,H,meta.floor,
    (u,y,d,w,h,k,c,tilt=0)=>{
      assert([u,y,d,w,h,k,c,tilt].every(Number.isFinite));
      assert(w>0&&h>0&&k>0);
      boxes.push({u,y:y-meta.low,d,w,h,k,c,tilt});
    },0);
  assert(emitted&&boxes.length>0);
  const info={uid,site:meta.site,wall:j,paint,origin:[x,z],axis:[uX,uZ],length:round(L),height:round(H),emitted:boxes.length};
  faces.push(info);
  return {uid,wall:j,x,z,low:meta.low,uX,uZ,L,boxes,info};
}
const portal=face('-11_-1#291',7,-45),short=face('-11_-1#291',6,-47);
const clinic=face('-5_-11#4623',4,-126),mall=face('-5_-11#4624',52,-127);
const inner=portal.boxes.filter(b=>Math.abs(b.w-1.378)<.0001&&b.h>16).sort((a,b)=>b.u-a.u);
assert.equal(inner.length,2);
const limits=[inner[0].u-inner[0].w/2,inner[1].u+inner[1].w/2];
assert(Math.abs(limits[0]-limits[1]-7.512)<.001);
assert(!portal.boxes.some(b=>b.u+b.w/2>limits[1]+.040&&b.u-b.w/2<limits[0]-.040&&b.y-b.h/2<4.92&&b.y+b.h/2>0));
for(const f of [portal,short]){
 const handles=f.boxes.filter(b=>b.w===.031&&b.h===.687);
 f.info.handlePairs=handles.length/2;
 assert.equal(f.info.handlePairs,f===portal?17:6);
}
const cross=portal.boxes.filter(b=>b.c===0x69d23d);
assert.equal(cross.length,2);
const louver=mall.boxes.filter(b=>b.tilt===.155);
assert.equal(louver.length,9);
const cloth=clinic.boxes.filter(b=>b.tilt===.314);
assert.equal(cloth.length,2);
assert(cloth.some(b=>b.c===0x20426b)&&cloth.some(b=>b.c===0xe5ae29));
async function check(point,pan,px,py,face,note,target,kind='mark'){
  const c=await camera(point),s=c.pano.shots.find(q=>q.file==='pan-'+pan+'.jpg');
  const rel=c.pano.id+'/'+s.file;
  assert(existsSync('refs/roadview/residence/'+rel));
  const lens=430/Math.tan(rad(s.fov)/2),a=rad(s.pan),t=rad(s.tilt);
  const right=(px-700)/lens,up=(430-py)/lens;
  const g=Math.cos(t)-Math.sin(t)*up;
  const dx=g*Math.sin(a)+right*Math.cos(a),dz=-g*Math.cos(a)+right*Math.sin(a);
  const dy=Math.sin(t)+up*Math.cos(t);
  const {x,z,low,uX,uZ,L}=face;
  const dist=((x-c.x)*uZ-(z-c.z)*uX)/(dx*uZ-dz*uX);
  const u=(c.x+dist*dx-x)*uX+(c.z+dist*dz-z)*uZ;
  const y=c.y+dist*dy-low;
  assert(dist>0&&u>=0&&u<=L);
  const m={point,image:rel,date:c.pano.photodate,pan:s.pan,tilt:s.tilt,fov:s.fov,uid:face.uid,wall:face.wall,
    kind,note,sample:[px,py],projected:[round(u),round(y)]};
  if(kind==='interval'){
    assert(u>=target[0]&&u<=target[1]);
    m.target=target.map(round);
  }else{
    const [mu,my]=target;
    assert(mu>=0&&mu<=L);
    const X=x+uX*mu-c.x,Z=z+uZ*mu-c.z;
    const horiz=X*Math.sin(a)-Z*Math.cos(a);
    const vertical=low+my-c.y;
    const depth=horiz*Math.cos(t)+vertical*Math.sin(t);
    const screenX=700+lens*(X*Math.cos(a)+Z*Math.sin(a))/depth;
    const screenY=430-lens*(vertical*Math.cos(t)-horiz*Math.sin(t))/depth;
    Object.assign(m,{target:[round(mu),round(my)],errorUM:round(Math.abs(mu-u)),
      errorYM:round(Math.abs(my-y)),predicted:[round(screenX),round(screenY)],errorPx:round(Math.hypot(screenX-px,screenY-py))});
  }
  marks.push(m);
}
await check(14,'329',704,339,portal,'안쪽 문설주 왼쪽',[limits[0],5.024],'portal');
await check(14,'329',972,339,portal,'안쪽 문설주 오른쪽, 나무에 일부 가림',[limits[1],5.024],'portal');
await check(14,'329',658,336,portal,'바깥 문설주 왼쪽',[limits[0]+inner[0].w,5.024],'portal');
await check(14,'329',1032,336,portal,'바깥 문설주 오른쪽',[limits[1]-inner[1].w,5.024],'portal');
await check(125,'329',548,410,portal,'푸른 부동산 간판 중간',labels.get(106));
await check(125,'000',900,298,short,'흑청색 통증의학과 띠',labels.get(107));
await check(126,'000',853,380,portal,'약국 간판 중앙',labels.get(109));
await check(126,'000',932,243,portal,'피부과 푸른 유리 패널',labels.get(108));
await check(126,'000',885,447,portal,'약국 녹색 십자',[cross[0].u,cross[0].y]);
await check(126,'329',357,378,portal,'검은 카페 전면',[75.06,portal.L],'interval');
await check(141,'060',953,228,clinic,'이비인후과가 있는 파란 패널 중앙',labels.get(105));
await check(141,'060',765,212,clinic,'3개 층 사이의 어두운 후퇴면',[1.45*clinic.L/6,2.45*clinic.L/6],'interval');
await check(140,'104',398,254,mall,'루버 하단 왼편, 가로수에 부분 가림',[0,louver[0].w],'interval');

const {south,baileyWalk,baileyConflict}=await import('../../../src/character/world/seoul/estateFrontagePlan.ts');
const hd=readFileSync('src/character/world/seoul/hdRoads.ts','utf8');
const groundLine=hd.slice(hd.indexOf('export function planeH('),hd.indexOf('\n}',hd.indexOf('export function planeH('))+2);
const esm=ts.transpileModule(groundLine,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext}}).outputText;
const {planeH}=await import('data:text/javascript;base64,'+Buffer.from(esm).toString('base64'));
const raw=new SeoulGround();
await raw.ensure(-10265,-290,-10125,-210);
const plane=(x,z)=>planeH((a,b)=>raw.sample(a,b),x,z);
const wallPoint=(f,u,d)=>[f.x+u*f.uX+d*f.uZ,f.z+u*f.uZ-d*f.uX];
const apron=readFileSync('src/character/world/seoul/estateFrontage.ts','utf8');
assert(apron.includes('[-15.62,-14.3,')&&apron.includes('band(s,\'pavers\',c,-63.42,54.09,l,r,.274,'));
assert(BAILEY_SQUARE_GLSL.includes('float bSill=.479+.008*(lu-28.55)'));
const samples=[];
let count=0;
for(let i=0;i<=30;i++){
 const u=limits[1]+.045+i*(limits[0]-limits[1]-.090)/30;
 const [a,b]=wallPoint(portal,u,0);
 const [s,d]=south.local(a,b);
 const y=plane(a,b);
 const line=portal.low+.479+.008*(u-28.55);
 const coverage=d+15.62;
 assert(coverage>=0);
 const h=y+.274;
 const centre=portal.low+4.94-h;
 assert(centre>3.80);
 for(let j=0;j<=60;j++){
   const q=wallPoint(portal,u,.103*j);
   assert(baileyWalk(...q));
   assert(!baileyConflict(...q,.029,false));
   count++;
 }
 samples.push({wallU:round(u),station:round(s),setback:round(d),overlapM:round(coverage),headroomM:round(centre),
   apron:round(h),virtualSill:round(line),virtualMinusApronM:round(line-h)});
}
const entry={note:'Projected walk under front trim, sampled from local 5 m triangles and measured apron elevation. The optical sill belongs to the wall effect, not to the collision mesh. This is not a through passage.',
 count,lines:samples.length,minHeadroomM:Math.min(...samples.map(r=>r.headroomM)),minOverlapM:Math.min(...samples.map(r=>r.overlapM)),
 minSillDeltaM:Math.min(...samples.map(r=>r.virtualMinusApronM)),maxSillDeltaM:Math.max(...samples.map(r=>r.virtualMinusApronM)),samples};

const groups={};
for(const kind of ['portal','mark','interval']){
 const rows=marks.filter(m=>m.kind===kind);
 const r={count:rows.length};
 if(kind!=='interval'){
   for(const k of ['errorUM','errorYM','errorPx'])r['maxE'+k.slice(1)]=Math.max(...rows.map(m=>m[k]));
 }
 groups[kind]=r;
}
assert(groups.portal.maxErrorUM<.28);
const result={caveat:'Manual 1400×860 wall-plane picks. Camera eye estimated from terrain +2.5m. Occlusion, fascia depth, heading, stitching and terrain errors remain. Intervals test horizontal inclusion only. Visual output and rear passage are not certified.',
  faces,groups,marks,entry};
writeFileSync('refs/residence/reconcile-fronts.json',JSON.stringify(result,null,2)+'\n');
console.log({faces:faces.length,boxes:faces.reduce((a,f)=>a+f.emitted,0),groups,entry:{...entry,samples:undefined}});
