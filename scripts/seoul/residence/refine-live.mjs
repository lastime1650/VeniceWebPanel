// Build the pre-registry row index for only the observed positions.
import assert from 'node:assert/strict';
import {decoder,read,write,record,digest} from './refine-loader.mjs';
const {skylineTile}=await decoder(true);
const disp=read('refs/residence/reconcile-disposition.json');
const source=read('refs/residence/reconcile-city.json').records;
const selected=disp.rows.filter(q=>q.category!=='noCoordinate'&&disp.pending.includes(q.category));
assert.equal(selected.length,401);
const index=read('public/seoul-bld/index.json').tiles;
const labels=read('public/seoul-bld-dong/index.json').tiles;
const search=new Map();
function add(key,point) {
  if(!index[key])return;
  if(!search.has(key))search.set(key,[]);
  search.get(key).push(point);
}
for(const q of selected){
  const r=source.find(x=>x.pk===q.pk);
  const locations=[...r.sourceNGII,...r.osm,...r.gis].map(a=>a.xy??a.center);
  assert(locations.length);
  for(const [x,z] of locations){
    for(let i=Math.floor((x-145)/1000);i<=Math.floor((x+145)/1000);i++)
      for(let j=Math.floor((z-145)/1000);j<=Math.floor((z+145)/1000);j++)add(i+'_'+j,[x,z]);
  }
  for(const [key,i]of r.existingTitle)add(key,[...locations[0],i]);
  for(const a of r.live||[])add(a.tile,[...locations[0],a.index]);
}
const totals={count:0,rows:0,subset:0};
const tiles={};
for(const [key,locations]of [...search].sort()){
  const t=await skylineTile(key);assert(t,key);
  const hash=digest(key);assert.equal(hash,index[key][2]);
  const dong=labels[key]?.[0]===hash?labels[key][1]:{};
  const rows=[];
  for(let i=0;i<t.n;i++){
    if(!Number.isFinite(t.cx[i]+t.cz[i]))continue;
    if(!locations.some(([x,z,j])=>j===i||Math.abs(t.cx[i]-x)<=142&&Math.abs(t.cz[i]-z)<=142))continue;
    const data=record(t,i);
    data.label=dong[i]??null;
    data.owner=[Math.floor(t.cx[i]/200),Math.floor(t.cz[i]/200)];
    rows.push(data);
  }
  tiles[key]={digest:hash,origin:[t.ox,t.oz],n:t.n,rows};
  totals.count++;totals.rows+=t.n;totals.subset+=rows.length;
}
write('live',{totals,tiles});
console.log(totals);
