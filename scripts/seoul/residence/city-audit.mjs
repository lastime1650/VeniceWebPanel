// Decode every tile with the old and new production code. No ID is ever
// passed through Number: the long building-register keys have up to 22 digits.
import './runtime.mjs';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {registerHooks} from 'node:module';
import {pathToFileURL} from 'node:url';
const source='src/character/world/seoul/',saved='backup/residence-city-20261214-0313/', bk=saved+'seoul/';
const full=pathToFileURL(source).href, prior=pathToFileURL(bk).href;
registerHooks({
  resolve(spec,c,next){
    if(spec.startsWith('../') && c.parentURL?.startsWith(prior))
      return next(spec,{...c,parentURL:c.parentURL.replace(prior,full)});
    return next(spec,c);
  }
});
const old=await import(prior+'rapidBuildings.ts'), now=await import(full+'rapidBuildings.ts');
import {createHash} from 'node:crypto';
import {atomicWrite} from '../../render/atomic-write.mjs';
import {freemem} from 'node:os';
const root='refs/residence/',out=root+'city/';
const data=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const original=data(saved+'reconcile-disposition.json');
const list=original.rows.filter(r=>original.pending.includes(r.category));
const titles=new Map(data(saved+'reconcile-city.json').records.map(r=>[r.pk,r]));
const digest=f=>createHash('sha256').update(fs.readFileSync(f)).digest('hex');
for(const k of ['reconcile-city','reconcile-disposition'])
  assert.equal(digest(root+k+'.json'),digest(saved+k+'.json'));
assert.equal(digest('refs/roadview/residence/captures.json'),digest(saved+'captures.json'));
const byId=new Map(list.map(r=>[r.pk,r]));
assert.equal(list.length,1005);assert.equal(byId.size,1005);
const records=[], linked=new Map(), used=new Set(), byTile=new Map();
const input=['locator','refine'];
const flats=data(out+'flats-decisions.json'), border=data(out+'hangdong-original.json');
const supplement=new Map(flats.records.map(r=>[r.pk,r]));
assert.equal(supplement.size,flats.records.length);
const expectedSupport=new Set(['2_0:1473','2_0:1790','2_0:1792','3_0:2427']);
for(const {source:r}of data(out+'locator-decisions.json').retired)expectedSupport.add(r.key+':'+r.index);
for(const row of flats.support)expectedSupport.add(row.retired?row.retired.key+':'+row.retired.i:row.key+':'+row.index);
const legacy=data(out+'legacy-decisions.json');
for(const row of legacy.records)expectedSupport.add(row.id);
const boundary=[];
for(const [chunk,rows]of Object.entries(border)){
  const [i,j]=chunk.split(',').map(Number);
  assert.equal(await now.rapidChunk(i,j),null);
  const tmp=structuredClone(rows);
  now.applyBorderHomes(rows,i,j);
  for(let b=0;b<rows.length;b++)if(!now.rapidInfoOf(rows[b][0]))assert.deepEqual(tmp[b],rows[b]);
}
for(const channel of input){
  const rows=data(out+channel+'-decisions.json').records;
  assert.equal(rows.length,channel==='locator'?604:401);
  for(const earlier of rows){
    const row=supplement.get(earlier.pk)??earlier;
    if(earlier!==row)assert(channel==='locator' && earlier.action==='held');
    const {pk,gu,key,index,category,action,reason,evidence}=row;
    assert.equal(typeof pk,'string');assert(!used.has(pk));used.add(pk);
    const oldRow=byId.get(pk),reg=titles.get(pk);
    assert(oldRow&&reg&&gu===oldRow.gu&&oldRow.category===category,pk);
    assert.equal(channel==='locator',category==='noCoordinate');
    assert(['updated','held','added','present'].includes(action));
    assert(reason&&evidence&&Object.keys(evidence).length);
    const accepted=action==='added'||action==='updated';
    const item={pk,gu,site:row.siteDisplay||row.site||oldRow.site||reg.site||'',number:oldRow.number||row.number||'',
      category,action,channel:row===earlier?channel:'flats',address:evidence.address||'',reason,limits:row.limits||[],
      title:{floors:reg.floors,height:reg.height||null,area:reg.area||null,approved:reg.approved},
      key:key??null,index:index??null};
    records.push(item);
    if(row.fallback){
      const region=key.slice(4);
      const previous=data(out+'hangdong-original.json')[region][index];
      const b=border[region][index],meta=now.rapidInfoOf(b[0]);
      assert(action==='updated' && meta && b[1]===reg.height && b[4]===item.site && meta.fl===reg.floors &&
        meta.dong===row.dong && meta.year===Number(row.date.slice(0,4)) && previous[1]===row.fallback.height,pk);
      assert.deepEqual(previous[0],b[0]);
      item.before=row.fallback;
      item.after={...row.fallback,name:b[4],height:b[1],year:meta.year};
      boundary.push(item);
      continue;
    }
    if(key!=null && Number.isInteger(index)){
      if(!byTile.has(key))byTile.set(key,[]);
      byTile.get(key).push([item,row]);
    }else assert(!accepted,pk);
    if(accepted){
      const id=key+':'+index;
      assert(!linked.has(id),'two titles on '+id);linked.set(id,item);
    }
  }
}
assert.equal(used.size,byId.size);
const {tiles}=data('public/seoul-bld/index.json'),numbers=data('public/seoul-bld-dong/index.json').tiles;
const sorted=Object.keys(tiles).sort();
const comparison={tiles:0,rows:0,activeBefore:0,activeAfter:0,bytesChecked:0,mutated:0,appended:0,masked:0,
  heightsChanged:0,floorsChanged:0,yearChanged:0,kindChanged:0,bothChanged:0,geometryChanged:0};
const changes=[],supported=[],missing=[];
const num=(v,d=3)=>Number(v.toFixed(d));
function active(t,i){return i<t.n&&Number.isFinite(t.cx[i]+t.cz[i]);}
function shape(t,i){
  const r=t.ringStart[i],end=t.vertStart[t.ringStart[i+1]]*2;
  return t.verts.subarray(t.vertStart[r]*2,end);
}
function shapeEqual(a,b,i){
  if(a.ringStart[i+1]-a.ringStart[i]!==b.ringStart[i+1]-b.ringStart[i])return false;
  const l=shape(a,i),r=shape(b,i);
  if(l.length!==r.length)return false;
  for(let j=0;j<l.length;j++)if(l[j]!==r[j])return false;
  return true;
}
function state(t,i){
  if(!active(t,i))return null;
  const title=t.titles?.get(i);
  const nr=numbers[t.key];
  const number=title?(title.inferredNumber?0:title.dong):nr?.[0]===tiles[t.key][2]?nr[1][i]:0;
  return {height:num(t.h[i]/10),floors:t.small[i*8+2],year:t.year[i],kind:t.small[i*8],
      name:t.names[t.name[i]]??'',number:number||null,x:num(t.cx[i]),z:num(t.cz[i])};
}
const bounds={};
for(const key of sorted){
  if(freemem()<1230*1024**2)throw Error('Low free memory at '+key);
  const raw=fs.readFileSync('public/seoul-bld/'+key+'.bin');
  assert.equal(createHash('sha1').update(raw).digest('hex').slice(0,8),tiles[key][2],key);
  comparison.bytesChecked+=raw.byteLength;
  const a=await old.skylineTile(key),b=await now.skylineTile(key);
  assert(a&&b&&b.n>=a.n,key);
  comparison.tiles++;comparison.rows+=b.n;
  assert(a.ox===b.ox&&a.oz===b.oz);
  for(let i=0;i<b.n;i++){
    const p=active(a,i),q=active(b,i);
    comparison.activeBefore+=+p;comparison.activeAfter+=+q;
    if(!p&&!q)continue;
    const same=p&&q&&shapeEqual(a,b,i);
    if(same&&a.cx[i]===b.cx[i]&&a.cz[i]===b.cz[i]&&a.flags[i]===b.flags[i]&&
      a.h[i]===b.h[i]&&a.minH[i]===b.minH[i]&&a.year[i]===b.year[i]&&
      a.name[i]===b.name[i]&&a.names[a.name[i]]===b.names[b.name[i]]&&
      JSON.stringify(a.titles?.get(i))===JSON.stringify(b.titles?.get(i))){
        let equal=true;
        for(let j=0;j<8;j++)if(a.small[i*8+j]!==b.small[i*8+j])equal=false;
        if(equal)continue;
    }
    const id=key+':'+i,entry=linked.get(id);
    const before=state(a,i),after=state(b,i);
    const info={key,index:i,before,after,pk:entry?.pk??null};
    if(!p)comparison.appended++;
    else if(!q)comparison.masked++;
    else{
      comparison.mutated++;
      if(!same)comparison.geometryChanged++;
      if(entry){
        const differentH=Math.abs(before.height-after.height)>.0001,differentF=before.floors!==after.floors;
        comparison.heightsChanged+=+differentH;
        comparison.floorsChanged+=+differentF;
        comparison.bothChanged+=+(differentH&&differentF);
        comparison.yearChanged+=+(before.year!==after.year);
        comparison.kindChanged+=+(before.kind!==after.kind);
      }
    }
    if(!entry)supported.push(info);
    else changes.push(info);
    if(after){
      const u=Math.floor(after.x/200),v=Math.floor(after.z/200);
      assert.equal(Math.floor(u/5)+'_'+Math.floor(v/5),key,'tile '+id);
      const chunk=await now.rapidChunk(u,v);
      const verts=shape(b,i);
      const matches=chunk.filter(([f,h,min,k,n,c,fl])=>Math.abs(h-after.height)<.0001 &&
        (fl||0)===after.floors && f.length===(b.vertStart[b.ringStart[i]+1]-b.vertStart[b.ringStart[i]])*2 &&
        f.every((x,j)=>Math.abs(x-(j%2===0?b.ox:b.oz)-verts[j]*.05)<.00001));
      assert.equal(matches.length,1,'missing/duplicate 200m '+id);
      const [points,h,,kind]=matches[0],meta=now.rapidInfoOf(points);
      assert.equal(meta.year,after.year,id);assert.equal(meta.fl,after.floors,id);
      const merged=now.mergeRapid([],chunk,u*200,v*200);
      if(!merged.some(r=>r[0]===points))missing.push({id,reason:'replica'});
      assert(h>0&&h<700&&Number.isFinite(h),id);
      bounds[kind]=(bounds[kind]||0)+1;
    }
  }
  for(const [item,r]of byTile.get(key)??[]){
    item.before=state(a,item.index);
    if(item.action==='held')continue;
    const view=state(b,item.index);
    if(item.action==='present'){item.current=view;continue;}
    assert(view,'inactive '+item.pk);
    item.after=view;
    const expected=item.channel==='refine'?r.after:{height:r.height,floors:r.floors,kind:r.afterKind,year:Number(r.date.slice(0,4))};
    for(const col of ['height','floors','year','kind']){
      assert(expected[col]!=null&&Math.abs(expected[col]-view[col])<.0001,
        JSON.stringify({pk:item.pk,col,expected:expected[col],view:view[col]}));
    }
    if(item.action==='updated')assert(item.before,item.pk);
  }
}
assert.equal(changes.length,linked.size,'missing applied titles');
assert.deepEqual(new Set(supported.map(r=>r.key+':'+r.index)),expectedSupport);
assert.equal(records.filter(r=>r.channel==='flats').length,supplement.size);
assert.equal(boundary.length,6);
assert.equal(boundary.length,Object.values(border).flat().filter(r=>now.rapidInfoOf(r[0])).length);
for(const {id}of legacy.records){
  const hit=supported.find(v=>v.key+':'+v.index===id);
  assert(hit?.before&&!hit.after,id+' legacy row changed');
}
for(const row of records.filter(r=>r.after)){
  const {title,after}=row;
  if(title.height&&Math.abs(title.height-after.height)>=1e-4){
    assert(row.before?.height===after.height && row.limits.some(s=>s.includes('원래 높이 유지')) &&
      (title.height/title.floors<2.35||title.height/title.floors>4.35),JSON.stringify(row));
    row.heightHeld=true;
  }
  if(title.floors)assert.equal(title.floors,after.floors,row.pk);
}
assert.equal(comparison.activeBefore-comparison.masked+comparison.appended,comparison.activeAfter);
assert(!missing.length,JSON.stringify(missing));
const counts=(rows,field)=>{const a={};for(const r of rows)a[r[field]]=(a[r[field]]||0)+1;return a};
const districts=[...new Set(records.map(r=>r.gu))].sort();
assert.equal(districts.length,25);
const rollup=rows=>({size:rows.length,...counts(rows,'action')});
const stats={total:rollup(records),categories:Object.fromEntries(original.pending.map(k=>[k,rollup(records.filter(r=>r.category===k))])),
 districts:Object.fromEntries(districts.map(gu=>[gu,rollup(records.filter(r=>r.gu===gu))])),
 changedDistricts:new Set(records.filter(r=>r.after).map(r=>r.gu)).size,comparison,bounds,missing,
 legacy:legacy.stats,boundaryUpdated:boundary.length,heightHeld:records.filter(r=>r.heightHeld).length,
 heightsChanged:records.filter(r=>r.after&&r.before&&r.before.height!==r.after.height).length,
 floorsChanged:records.filter(r=>r.after&&r.before&&r.before.floors!==r.after.floors).length,
 unlinked:supported.length,titleRows:changes.length+boundary.length,photos:digest('refs/roadview/residence/captures.json'),
 inputSHA256:Object.fromEntries([...input,'flats','legacy'].map(f=>[f,digest(out+f+'-decisions.json')]))};
records.sort((l,r)=>l.gu.localeCompare(r.gu,'ko')||l.site.localeCompare(r.site,'ko')||l.pk.localeCompare(r.pk));
await atomicWrite(out+'audit.json',JSON.stringify({stats,supported,records},null,2)+'\n');
console.log(stats.total,stats.changedDistricts,comparison,bounds);
console.log('Support geometry',supported.map(r=>[r.key,r.index,r.before?.name,r.after?.name]));
