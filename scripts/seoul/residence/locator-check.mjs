// Geometry-only review. Uses the shipped TypeScript modules and local SBLD files, no WebGL context.
import { registerHooks } from 'node:module';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import ts from 'typescript';
import {createHash} from 'node:crypto';
const inspect=process.argv.includes('--observe');

registerHooks({
  resolve(spec, parent, next) {
    if (spec.startsWith('.') && parent.parentURL?.endsWith('.ts')) {
      const url = new URL(spec + '.ts', parent.parentURL);
      if (existsSync(url)) return {url: url.href, shortCircuit: true};
    }
    return next(spec, parent);
  },
  load(url, context, next) {
    // Snapshot only the final input as passed to registryLocator. Other workstreams
    // run unchanged, using their normal public file loader.
    if(inspect && url.endsWith('/registryLocatorData.ts'))return {format:'module',source:'export const registryLocatorData={}; export const registryPair=null; export const registryAdel={}; export const registryAdelSite="";',shortCircuit:true};
    if (url.endsWith('.ts')) {
      const options = {target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext};
      let input=readFileSync(fileURLToPath(url),'utf8');
      // Tap the incoming tile before mutation in the test loader. The locator
      // module, corrections before it, and the geometry code run unmodified.
      if(!inspect && url.endsWith('/rapidBuildings.ts')){
        input=input.replace('registryLocator(registryRefine(estate, digest, index), digest)',
          'registryLocator((globalThis.locatorInput??(x=>x))(registryRefine(estate, digest, index)), digest)');
      }
      const source = ts.transpileModule(input,{compilerOptions:options}).outputText;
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


const root='refs/residence/city/locator-';
const read=s=>JSON.parse(readFileSync(root+s+'.json','utf8'));
const write=(s,v)=>writeFileSync(root+s+'.json',JSON.stringify(v)+'\n');
const moduleAt=stem=>import('../../../src/character/world/seoul/'+stem+'.ts');
const {skylineTile,rapidChunk,rapidInfoOf,rapidFacade}=await moduleAt('rapidBuildings');
const {registryLocator}=await moduleAt('registryLocator');
const {registryLocatorData}=await moduleAt('registryLocatorData');
const {FrontageIndex}=await moduleAt('buildingFaces');
const {facadeOf,dongNumber}=await moduleAt('facade');
const {extrude}=await moduleAt('rapidExtrusion');
const {SeoulGround}=await moduleAt('ground');
const keyOf=pts=>Array.from(pts,x=>Math.round(x*20)).join(',');
const ring=(t,j)=>Array.from(t.verts.subarray(2*t.vertStart[t.ringStart[j]],2*t.vertStart[t.ringStart[j]+1]),(v,i)=>(i%2?t.oz:t.ox)+v*.05);
const chunk=(x,z)=>[Math.floor(x/200),Math.floor(z/200)].join(',');
function geometry(t,i){
  const r=t.ringStart[i];
  let sig=2166136261;
  for(let k=t.vertStart[r]*2;k<t.vertStart[r+1]*2;k++)sig=Math.imul(sig^(t.verts[k]&65535),16777619);
  return sig>>>0;
}
function details(t,index){
  const i=index;
  return {key:t.key,index,ringHash:geometry(t,i),kind:t.small[i*8],style:t.small[i*8+1],levels:t.small[i*8+2],flags:t.flags[i],height:t.h[i],year:t.year[i],
    name:t.names[t.name[i]]??'',minH:t.minH[i],rings:t.ringStart[i+1]-t.ringStart[i],visible:Number.isFinite(t.cx[i]),
    title:t.titles?.get(i)??null,center:[t.cx[i],t.cz[i]]};
}
const gp=read('gaepo'),adel=read('adel');
const index=JSON.parse(local('seoul-bld/index.json').toString()).tiles;
if(inspect){
 const candidate=read('match');
 const ids=new Map(),appended=[];
 for(const v of Object.values(candidate.metrics))for(const a of v.raw){
    if(!ids.has(a.key))ids.set(a.key,new Set());
    ids.get(a.key).add(a.index);
 }
 for(const {source} of [...gp.removed,...gp.updated,{source:{index:gp.care.index}}])ids.get(gp.key).add(source.index);
 for(const row of [...adel.preserved,...adel.removed.map(q=>q.source),adel.royal.source])ids.get(row.key).add(row.index);
 const seen={},tiles={};
 for(const [key,indices] of [...ids.entries()].sort()){
    const t=await skylineTile(key);
    assert(t,key);
    const [n,bytes,digest]=index[key];
    const blob=local('seoul-bld/'+key+'.bin');
    assert.equal(createHash('sha1').update(blob).digest('hex').slice(0,8),digest);
    assert.equal(n,blob.readUInt32LE(16));
    assert.equal(createHash('sha256').update(blob).digest('hex'),candidate.sha256['public/seoul-bld/'+key+'.bin']);
    tiles[key]={n,current:t.n,digest};
    for(const i of indices)seen[key+'#'+i]=details(t,i);
    for(const [i,title]of t.titles??[])if(!indices.has(i)&&Number.isFinite(t.cx[i]))appended.push(details(t,i));
 }
 write('live',{seen,tiles,appended});
 console.log('observed',Object.keys(seen).length,'rows and',appended.length,'more titles in',ids.size,'tiles');
 process.exit(0);
}
const {records,retired,split}=read('decisions');
const choices=records.filter(a=>a.applied);
const original=read('live');
assert.equal(new Set(choices.map(x=>x.pk)).size,choices.length);
const validation={tiles:0,chunks:0,seen:0,guards:0,roofError:0,maxBaseGap:-Infinity,untouchedShapes:0,added:[],split:[],hidden:[],rows:[]};
const shapes=new Map(),affected=new Set();
assert.equal(Object.values(registryLocatorData).reduce((s,v)=>s+v[1].length,0),choices.length-1-adel.added.length+retired.length);
for(const [key,[digest,values]]of Object.entries(registryLocatorData)){
 let captured;
 globalThis.locatorInput=t=>{captured=structuredClone(t);return t;};
 const t=await skylineTile(key);
 assert(t,key);
 assert.equal(index[key][2],digest);
 const bytes=local('seoul-bld/'+key+'.bin');
 assert.equal(createHash('sha1').update(bytes).digest('hex').slice(0,8),digest);
 const base=captured;captured=null;globalThis.locatorInput=null;
 assert(base);assert.equal(base.key,key);
 const source=structuredClone(t);
 registryLocator(t,digest);
 assert.deepEqual(source,t);
 validation.tiles++;
 const sameShape=(a,b,i)=>{
    const vertices=x=>x.verts.subarray(2*x.vertStart[x.ringStart[i]],2*x.vertStart[x.ringStart[i+1]]);
    assert.deepEqual(vertices(a),vertices(b));
    assert.equal(a.ringStart[i],b.ringStart[i]);assert.equal(a.ringStart[i+1],b.ringStart[i+1]);
 };
 assert.equal(t.n,base.n+(key===gp.key?1:0)+adel.added.filter(x=>x.key===key).length);
 assert.equal(t.ringStart.length,t.n+1);assert.equal(t.vertStart.length,t.ringStart[t.n]+1);
 assert.equal(t.vertStart.at(-1)*2,t.verts.length);
 for(let k=0;k<base.n;k++){
    if(key===gp.key&&k===split.original.index)continue;
    sameShape(t,base,k);validation.untouchedShapes++;
 }
 const guarded=(input,d)=>{
    const save=structuredClone(input);
    registryLocator(input,d);
    assert.deepEqual(input,save);
    validation.guards++;
 };
 guarded(structuredClone(base),'mismatch');
 if(key in adel.before){
    const wrong=structuredClone(base);
    wrong.n++;guarded(wrong,digest);
    assert.equal(base.n,adel.before[key]);assert.equal(t.n,adel.after[key]);
    for(const r of adel.preserved.filter(r=>r.key===key)){
      const before=details(base,r.index);
      assert.equal(keyOf(ring(base,r.index)),keyOf(r.pts));
      assert.deepEqual(before,original.seen[key+'#'+r.index]);
      assert.deepEqual(before,details(t,r.index));
      const changed=structuredClone(base);changed.cx[r.index]=Infinity;guarded(changed,digest);
      const modified=structuredClone(base);modified.verts[2*modified.vertStart[modified.ringStart[r.index]]]+=1;guarded(modified,digest);
    }
 }
 if(key===gp.key){
    const bad=structuredClone(base);
    bad.n++;guarded(bad,digest);
    assert.equal(base.n,gp.before);
    assert.deepEqual(details(base,gp.care.index),details(t,gp.care.index));
    assert.equal(keyOf(ring(base,split.original.index)),keyOf(split.original.pts));
 }
 for(const args of values){
    const [i,signature,kind,style,floors,h,year,flags,beforeName,site,dong,height,approved,newLevels]=args;
    const before=original.seen[key+'#'+i];
    assert.equal(before.visible,true);assert.equal(before.title,null);
    assert.deepEqual(details(base,i),before);
    assert.equal(geometry(base,i),signature);
    const badGeometry=structuredClone(base),badYear=structuredClone(base),claimed=structuredClone(base);
    badGeometry.verts[2*badGeometry.vertStart[badGeometry.ringStart[i]]]+=1;
    badYear.year[i]=year===1?0:1;
    claimed.titles??=new Map();
    claimed.titles.set(i,{site:'reserved',dong:0,inferredNumber:true});
    for(const input of [badGeometry,badYear,claimed])guarded(input,digest);
    if(newLevels===0){
      const old=retired.find(v=>v.source.key===key&&v.source.index===i);
      assert(old);assert.equal(t.cx[i],Infinity);
      assert.equal(t.h[i],h);assert.equal(geometry(t,i),signature);
      assert.equal(keyOf(ring(t,i)),keyOf(old.source.pts));
      validation.hidden.push({key,index:i,source:old.source.name,previousOwner:chunk(...before.center)});
    }
 }
 const rebuilt=registryLocator(structuredClone(base),digest);
 assert.deepEqual(rebuilt,t);
 for(const row of choices.filter(x=>x.key===key)){
    const i=row.index;
    const after=details(t,i);
    if(row.mechanism==='splitFirst'||row.mechanism==='splitAdded'){
      const expected=split.after[row.mechanism==='splitFirst'?0:1];
      assert.equal(keyOf(ring(t,i)),keyOf(expected.pts));assert.equal(expected.number,row.dong);
      validation.split.push({key,index:i,sourceIndex:split.original.index,operation:row.action,dong:row.dong,center:expected.center,area:expected.area});
    }else if(row.mechanism==='missingTower'){
      const expected=adel.added.find(v=>v.key===key&&v.index===i);
      assert(expected&&i>=base.n);
      assert.equal(keyOf(ring(t,i)),keyOf(expected.pts));assert.equal(expected.number,row.dong);
      validation.added.push({key,index:i,survey:expected.survey,dong:row.dong,center:expected.center,area:expected.quantizedArea});
    }else{
      const before=original.seen[key+'#'+i];
      assert.equal(after.ringHash,before.ringHash);assert.deepEqual(after.center,before.center);
    }
    assert.equal(t.minH[i],0);assert.equal(t.flags[i]&8,8);
    assert.equal(t.small[i*8+2],row.floors);assert.equal(t.year[i],Number(row.date.slice(0,4)));
    assert.equal(t.titles.get(i).dong,row.dong);assert.equal(t.titles.get(i).site,row.siteDisplay);
    assert(Math.abs(t.h[i]/10-row.height)<.000001);
    assert.equal(t.small[i*8],row.afterKind);assert(after.visible);
    const batch=chunk(t.cx[i],t.cz[i]);affected.add(batch);
    const keyRing=keyOf(ring(t,i));assert(!shapes.has(keyRing));
    shapes.set(keyRing,{source:row.mechanism,row,batch});
 }
}
assert.equal(validation.hidden.length,retired.length);
assert.equal(validation.added.length,adel.added.length);
assert.equal(validation.split.length,2);
assert.equal(shapes.size,choices.length);
const excluded=[...retired.map(x=>x.source),split.original];
const forbidden=new Set(excluded.map(x=>keyOf(x.pts)));
for(const r of excluded)affected.add(chunk(...original.seen[r.key+'#'+r.index].center));
const seen=new Set();
for(const k of affected){
  const [i,j]=k.split(',').map(Number);
  const rows=await rapidChunk(i,j);
  const ground=new SeoulGround();
  let loaded=false;
  const H=(x,z)=>ground.sample(x,z);
  for(const [pts,h,min,kind,name,colour,levels] of rows){
    const id=keyOf(pts);
    assert(!forbidden.has(id));
    const target=shapes.get(id);
    if(!target)continue;
    assert(!seen.has(id));seen.add(id);
    const {source,row,batch}=target;
    assert.equal(k,batch);assert.equal(levels,row.floors);
    assert.equal(min,0);if(row.afterKind===1)assert.equal(kind,'apartments');
    const info=rapidInfoOf(pts);
    assert.equal(info.dong,row.dong||0);
    assert(Math.abs(h-row.height)<.000001);
    if(!loaded){await ground.ensure(i*200-100,j*200-100,i*200+300,j*200+300);loaded=true;}
    const z0=[],z1=[];let area=0;
    for(let m=0;m<pts.length;m+=2){
      const n=(m+2)%pts.length;
      const u=pts[n]-pts[m],v=pts[n+1]-pts[m+1],L=Math.hypot(u,v);
      area+=pts[m]*pts[n+1]-pts[n]*pts[m+1];
      for(const [a,count]of [[z0,1+Math.floor(L/10)],[z1,1+Math.ceil(2*L)]]){
        for(let p=0;p<count;p++)a.push(H(pts[m]+u*p/count,pts[m+1]+v*p/count));
      }
    }
    const low=Math.min(...z0)-.2,top=z0.reduce((a,b)=>a+b)/z0.length+h;
    const gap=low-Math.min(...z1);
    const front=new FrontageIndex([],pts[0],pts[1],200),plan=front.plan(pts,[],false);
    const fc=rapidFacade(facadeOf(kind,h,min,levels,colour,()=>.42),info);
    const geo=extrude(pts,low,top,fc.tint,()=>.42,fc.fac,min,dongNumber(name),-1,plan,0,H);
    assert(geo);
    const pos=geo.roof.attributes.position,idx=geo.roof.index.array;
    let roof=0;
    for(let k=0;k<idx.length;k+=3){
      const [a,b,c]=idx.subarray(k,k+3);
      roof+=(pos.getZ(b)-pos.getZ(a))*(pos.getX(c)-pos.getX(a))-(pos.getX(b)-pos.getX(a))*(pos.getZ(c)-pos.getZ(a));
    }
    const error=Math.abs(roof/Math.abs(area)-1);
    assert(error<.001);
    for(const mesh of Object.values(geo)){
      for(const attr of Object.values(mesh.attributes))assert(attr.array.every(Number.isFinite));
      mesh.dispose();
    }
    validation.rows.push({pk:row.pk,pts:Array.from(pts,x=>Math.round(x*20)/20),source,key:row.key,index:row.index,name,kind,levels,h,dong:info.dong,owner:k,min:low,max:top,error,gap});
    validation.roofError=Math.max(validation.roofError,error);
    validation.maxBaseGap=Math.max(validation.maxBaseGap,gap);
  }
}
validation.seen=seen.size;validation.chunks=affected.size;
assert.equal(validation.seen,shapes.size);
console.log(JSON.stringify({...validation,rows:undefined,hidden:validation.hidden.length,added:validation.added.length}));
console.log(validation.rows.filter(q=>q.gap>0));
assert(validation.maxBaseGap<=0);
write('runtime',validation);
