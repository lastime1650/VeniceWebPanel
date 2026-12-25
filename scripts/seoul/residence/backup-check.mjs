import fs from 'node:fs';
import path from 'node:path';
import {transformSync} from 'esbuild';
const original='backup/residence-20261213-2054/seoul',tag='baseline',residence=true;
const p={route:(match,fn)=>{}};
if(tag==='dist')throw Error('Backup replay is dev only');
    // Reuse Vite's resolved URLs (including its module timestamps) for all imports.
    const base='/src/character/world/seoul/';
    for(const name of residence?['seoulWorld','facade','rapidBuildings','rapidExtrusion','buildingFaces','buildingKit','citySkyline','hdRoads','hdFacilities','replicaBuildings','ground','apartmentSurvey']:['seoulWorld','facade','interiors','rapidBuildings']){
      const file=name+'.ts', url=base+file;
      const current=await (await fetch('http://localhost:5173'+url)).text();
      const paths=[...current.matchAll(/from "([^"]+)"/g)].map(m=>m[1]);
      const js=transformSync(fs.readFileSync(path.join(original,file),'utf8'),{loader:'ts',format:'esm'}).code;
      const body=js.replace(/from "([^"]+)"/g,(_,rel)=>{
        const key=rel.startsWith('.')?path.posix.resolve(base,rel)+'.ts':
          '/node_modules/.vite/deps/'+rel.replaceAll('/','_').replace('.js','__js')+'.js';
        const resolved=paths.find(p=>p.split('?')[0]===key);
        if(!resolved)throw Error('Unresolved original import '+key);
        return 'from "'+resolved+'"';
      });
      await p.route(u=>u.pathname===url,r=>r.fulfill({contentType:'text/javascript',body}));
    }
  
console.log('backup replay ok');
