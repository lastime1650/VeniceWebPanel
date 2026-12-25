// Snapshot the decoded geometry AFTER the versioned corrections and retirements.
// Ignoring building parts is intentional. Entrance positions are fitted to the
// outside walls at ground level using the same raw point order as extrude().
import './runtime.mjs';
import fs from 'node:fs';
import {createHash} from 'node:crypto';
import {freemem} from 'node:os';
import assert from 'node:assert/strict';
import {atomicWrite} from '../../render/atomic-write.mjs';
const {skylineTile}=await import('../../../src/character/world/seoul/rapidBuildings.ts');
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const path='refs/residence/profile-cache';
const inputs=['public/seoul-bld/index.json','public/seoul-bld-dong/index.json',
  ...['rapidBuildings','naruteoBuildingFix','naruteoBuildingEstates','estateExpansion','estateExpansionData','estateExpansionUse','estateExpansionUseData',...(fs.existsSync('src/character/world/seoul/estateExpansionClear.ts')?['estateExpansionClear']:[]),'resolvedEstates','resolvedEstatesData','resolvedEstatesImun','resolvedEstatesImunData','resolvedEstatesHeight','resolvedEstatesHeightData',
    'resolvedEstatesGaepo','resolvedEstatesGaepoData','resolvedEstatesRefit','resolvedEstatesRefitData',
    ...fs.readdirSync('src/character/world/seoul').filter(s=>/^(residencePodium.*|estateExpansionAnnex.*|registryRefine.*|registryLocator.*|registryFlats.*|registryLegacy.*)\.ts$/.test(s)).sort().map(s=>s.slice(0,-3))].map(s=>'src/character/world/seoul/'+s+'.ts'), 'scripts/seoul/residence/inventory.mjs'];
const version=createHash('sha1');
for(const f of inputs)version.update(fs.readFileSync(f));
const source=version.digest('hex').slice(0,12);
const folder=path+'/'+source;
fs.mkdirSync(folder,{recursive:true});
const tiles=read(inputs[0]).tiles,dongs=read(inputs[1]).tiles;
const total={rows:0,active:0,apartments:0,homes:0,titles:0,tiles:0};
const other=new Set([2,3,18,19,32,33]);
for(const [key] of Object.entries(tiles).sort(([a],[b])=>a.localeCompare(b))){
  if(freemem()<2*1024**3)throw Error('Low memory. Rerun to resume at tile boundary.');
  const filename=folder+'/'+key+'.json';
  if(!fs.existsSync(filename)){
    const b=fs.readFileSync('public/seoul-bld/'+key+'.bin');
    const digest=createHash('sha1').update(b).digest('hex').slice(0,8);
    assert.equal(digest,tiles[key][2],key);
    const t=await skylineTile(key);
    assert(t,key);
    const d=dongs[key]?.[0]===digest?dongs[key][1]:{};
    const stats={rows:t.n,active:0,apartments:0,homes:0,titles:0,tiles:1};
    const a=[],corrected=[];
    for(let i=0;i<t.n;i++){
      if(!Number.isFinite(t.cx[i]+t.cz[i]))continue;
      stats.active++;
      const k=t.small[i*8],fl=t.small[i*8+2],h=t.h[i]/10;
      if (t.titles?.has(i) && t.minH[i]<5) {
        const title=t.titles.get(i),rings=[];
        for(let r=t.ringStart[i];r<t.ringStart[i+1];r++)
          rings.push(Array.from(t.verts.subarray(t.vertStart[r]*2,t.vertStart[r+1]*2)));
        corrected.push([i,title.site,title.dong,k,fl,rings]);
      }
      const apt=k===1||k===19&&h>18;
      if(apt)stats.apartments++;
      if(!apt&&!other.has(k)) continue;
      if(!apt)stats.homes++;
      const title=t.titles?.get(i);
      if(title)stats.titles++;
      const ring=t.ringStart[i],pts=Array.from(t.verts.subarray(t.vertStart[ring]*2,t.vertStart[ring+1]*2));
      const site=title?.site??(t.name[i]>=0?t.names[t.name[i]]:'');
      a.push([i,apt?1:k,t.year[i],fl,h,title?.dong??d[i]??0,apt?site:'',t.minH[i]/10,Math.round(t.cx[i]),Math.round(t.cz[i]),pts]);
    }
    await atomicWrite(filename,JSON.stringify({digest,key,origin:[t.ox,t.oz],stats,rows:a,corrected}));
  }
  const {stats}=read(filename);
  for(const k in total) total[k]+=stats[k];
}
await atomicWrite(path+'/current.json',JSON.stringify({source,keys:Object.keys(tiles).sort(),total}));
console.log(source,total);
