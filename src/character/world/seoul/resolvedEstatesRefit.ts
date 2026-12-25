import type {Tile} from './rapidBuildings';
import {refitData,welfareData} from './resolvedEstatesRefitData';

/** Existing main blocks with a correct footprint and floor count but a former
 * house or villa use code. They already have the NGII name. Retain every
 * SBLD index and aerial material. No geometric search at runtime. */
export function refitResidentialUses(t:Tile,digest:string):void{
  const p=refitData[t.key];
  if(p&&p[0]===digest){
    for(const [i,kind,levels,oldHeight,oldYear,flags,dong,height,year] of p[1]){
      const a=i*8;
      if(i>=t.n||!Number.isFinite(t.cx[i])||t.titles?.has(i)||t.name[i]<0||
         t.small[a]!==kind||t.small[a+2]!==levels||t.h[i]!==oldHeight||
         t.year[i]!==oldYear||t.flags[i]!==flags||t.minH[i]!==0)continue;
      if(t.h instanceof Uint16Array)t.h=new Float64Array(t.h);
      t.h[i]=height*10;
      t.year[i]=year;
      t.flags[i]=(flags&~16)|8;
      t.small[a]=t.small[a+1]=1;
      t.titles??=new Map();
      t.titles.set(i,{site:t.names[t.name[i]],dong,inferredNumber:false});
    }
  }
  const w=welfareData, i=w.index;
  if(t.key!==w.key||digest!==w.digest||t.n!==w.before||!Number.isFinite(t.cx[i])||
    t.titles?.has(i)||t.small[i*8]!==3||t.small[i*8+2]!==3||t.h[i]!==100||
    t.year[i]!==1967||t.minH[i]!==0||t.flags[i]!==275)return;
  // 휘경동 외대역동로 51. Replace the obsolete six-corner construction shell
  // with the 13-corner named OSM facility inside it. Check the original ring
  // and the 200 m owner before changing any shared vertex buffer.
  const r=t.ringStart[i],a=t.vertStart[r]*2,b=t.vertStart[r+1]*2;
  if(t.ringStart[i+1]!==r+1 || b-a!==w.oldPts.length)return;
  const origin=(j:number)=>j%2?t.oz:t.ox;
  if(!w.oldPts.every((v,j)=>Math.round((v-origin(j))*20)===t.verts[a+j]))return;
  const xy=new Int16Array(w.pts.length);
  let x=0,z=0;
  for(let j=0;j<w.pts.length;j+=2){
    x+=w.pts[j];z+=w.pts[j+1];
    xy[j]=Math.round((w.pts[j]-t.ox)*20);
    xy[j+1]=Math.round((w.pts[j+1]-t.oz)*20);
  }
  x*=2/xy.length;z*=2/xy.length;
  if(Math.floor(x/200)!==Math.floor(t.cx[i]/200)||Math.floor(z/200)!==Math.floor(t.cz[i]/200))return;
  const diff=xy.length-(b-a),verts=new Int16Array(t.verts.length+diff);
  verts.set(t.verts.subarray(0,a));
  verts.set(xy,a);
  verts.set(t.verts.subarray(b),a+xy.length);
  t.verts=verts;
  for(let j=r+1;j<t.vertStart.length;j++)t.vertStart[j]+=diff/2;
  t.cx[i]=x;t.cz[i]=z;
  if(t.h instanceof Uint16Array)t.h=new Float64Array(t.h);
  t.h[i]=206.5;t.year[i]=2025;
  t.small.set([13,6,4,0,2,0,0,2],i*8);
  t.flags[i]=1|4|8|256|8192;
  t.name[i]=t.names.push(w.site)-1;
  t.titles??=new Map();
  t.titles.set(i,{site:w.site,dong:0,inferredNumber:true});
}
