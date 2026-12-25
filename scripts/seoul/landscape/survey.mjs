import fs from 'node:fs';
const base='data/seoul/region/',read=f=>JSON.parse(fs.readFileSync(f,'utf8'));
const index=read(base+'chunks.idx.json'),pack=fs.readFileSync(base+'chunks.pack');
const area=[],cycle=[],streams=[];
let park=0,forest=0;
for(const [key,[off,len]] of Object.entries(index)){
  const [i,j]=key.split(',').map(Number);
  const c=JSON.parse(pack.toString('utf8',off,off+len));
  for(const [kind,f] of c.a){
    if(kind==='water')area.push([i,j,f]);
    if(kind==='forest')forest++;
    if(kind==='park')park++;
  }
  for(const [k,w,p,flags] of c.r)if(k==='cycleway'&&!(flags&1))cycle.push([i,j,w,p]);
  for(const [k,p] of c.l)if(k==='waterway')streams.push([i,j,p]);
}
const stats={cells:Object.keys(index).length,water:area.length,park,forest,bike:cycle.length,streams:streams.length};
console.log(stats);
fs.mkdirSync('refs/tier3',{recursive:true});
fs.writeFileSync('refs/tier3/features.json',JSON.stringify({area,cycle,streams,stats}));
