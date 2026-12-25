// Generated row signatures from scripts/seoul/residence/approach-clear.py.
import type { Tile } from './rapidBuildings';
import { estateFacilities } from './estateExpansionAnnexData';

export const obsoleteEstates:Record<string,{digest:string;rows:number[][]}> = {
  "-4_-12": {"digest":"f8b9d8b5","rows":[[2183,3,3,94,1983,4,407,7550],[2220,3,2,63,1972,4,-481,7691],[2221,4,3,94,1985,4,-228,7654]]},
  "-15_1": {"digest":"8dadbec7","rows":[[2413,2,2,64,1989,4,-5985,-3720],[2419,2,2,64,1989,4,-6326,-5048],[2423,0,0,100,0,10,-6223,-4987],[2425,2,2,64,1989,8,-6363,-4849],[2426,2,2,64,1989,8,-7082,-5367],[2427,2,2,64,1989,8,-7055,-5062],[2428,2,2,64,1989,8,-6906,-5188],[2434,2,2,64,1989,8,-6798,-5462],[2435,2,2,64,1989,6,-6581,-5178]]},
  "-27_-7": {"digest":"b9173962","rows":[[2713,3,5,200,1972,4,4753,5224],[2714,0,0,70,1972,7,4872,5189],[2718,3,4,160,1972,4,5174,5008],[2837,0,0,70,0,10,5900,5253]]},
};

type NameRow=[number,number,number,number,number,number,number,number,string,string,number,number];
export const reconciledNames:Record<string,{digest:string;rows:NameRow[]}> = {
  "-11_-1": {"digest":"acd087e2","rows":[[83,1,1,34,1978,4,4699,3051,"반포경남아파트","래미안원베일리아파트",0,0],[166,3,5,182,2011,8,4725,5194,"남서울교회 선교센터","서울반포우체국",2023,231]]},
};

function sameFootprint(t:Tile,i:number,kind:number,floors:number,height:number,year:number,count:number,x:number,z:number){
  if(i>=t.n||!Number.isFinite(t.cx[i])||t.titles?.has(i))return false;
  const ring=t.ringStart[i],v=t.vertStart[ring];
  return t.small[i*8]===kind&&t.small[i*8+2]===floors&&t.year[i]===year&&t.h[i]===height&&
     t.vertStart[ring+1]-v===count&&t.verts[v*2]===x&&t.verts[v*2+1]===z;
}

// The signed rows are old footprints obstructing the surveyed roads or
// rebuilt estates. Keep source vertices and every downstream index stable.
export function clearFormerBuildings(t:Tile,digest:string):Tile{
  // Keep the heights of the residential towers, the floor count of each
  // facility and the original index. Only its own register can set height.
  const annex=estateFacilities[t.key];
  if(annex?.digest===digest)for(const [i,k,f,h,y,n,x,z,fc,from,to,kind,style,year,metres]of annex.rows){
    if(!sameFootprint(t,i,k,f,h,y,n,x,z)||t.small[i*8+1]!==fc||t.names[t.name[i]]!==from)continue;
    const idx=t.names.indexOf(to);
    t.name[i]=idx<0?t.names.push(to)-1:idx;
    t.year[i]=year;
    t.small[i*8]=kind;t.small[i*8+1]=style;
    if(metres){
      if(!(t.h instanceof Float64Array))t.h=Float64Array.from(t.h);
      t.h[i]=metres*10;
      t.flags[i]=(t.flags[i]&~(16|32|64))|8;
    }
  }
  // Two replacement footprints retain their original geometry. A zero
  // replacement height leaves the estimated height and its flags intact.
  const names=reconciledNames[t.key];
  if(names?.digest===digest)for(const [i,k,f,h,y,n,x,z,from,to,year,dm]of names.rows){
    if(!sameFootprint(t,i,k,f,h,y,n,x,z)||t.names[t.name[i]]!==from)continue;
    const idx=t.names.indexOf(to);
    t.name[i]=idx<0?t.names.push(to)-1:idx;
    t.year[i]=year;
    if(dm){
      t.h[i]=dm;
      t.flags[i]=(t.flags[i]&~(16|32|64))|8;
    }
  }
  const entry=obsoleteEstates[t.key];
  if(!entry||entry.digest!==digest)return t;
  for(const [i,kind,floors,height,year,count,x,z]of entry.rows){
    if(sameFootprint(t,i,kind,floors,height,year,count,x,z))t.cx[i]=Infinity;
  }
  return t;
}
