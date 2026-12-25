// Extract only public building entry positions. No names or access details are written.
import fs from 'node:fs';
import { createOSMStream } from 'osm-pbf-parser-node';

const path='data/seoul/src/south-korea-latest.osm.pbf';
const output='refs/residence/entrance-nodes.json';
const K=111320*Math.cos(37.5025*Math.PI/180);
const nodes=[], counts={};
for await (const block of createOSMStream(path,{withInfo:false})) {
  let stop=false;
  for (const node of Array.isArray(block)?block:[block]) {
    if (!node?.type) continue;
    if (node.type!=='node') {stop=true;break;}
    const tag=node.tags?.entrance;
    if (!tag || node.lat<37.4 || node.lat>37.72 || node.lon<126.75 || node.lon>127.2) continue;
    counts[tag]=(counts[tag]??0)+1;
    if (!['yes','main','staircase','home','residence','building','apartment'].includes(tag)) continue;
    if (node.tags.level && !/^(0|G|ground)$/.test(node.tags.level)) continue;
    nodes.push([+((node.lon-127.115)*K).toFixed(2),+((37.5025-node.lat)*110574).toFixed(2),tag,node.id]);
  }
  if (stop) break;
}
console.log(nodes.length,counts);
fs.writeFileSync(output,JSON.stringify({nodes,counts,source:path,size:fs.statSync(path).size}));
