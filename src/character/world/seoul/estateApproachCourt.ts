// Two in-estate parking decks lie between parallel retaining walls. The 5 m
// DTM averages the high and low sides. Interpolate only the roadway inside
// the surveyed stops. Keep the old road and residential footprints fixed.
function transition(y:number,grade:number,w:number){
  if(w<=0)return y;
  if(w>=1)return grade;
  return y+(grade-y)*w*w*(3-2*w);
}
/** Two legacy planting centres round across the nearest HD sample.
 * The inner face of F004 1288514 is visible without trees at 152 and 153. */
export function parkingCourtRoot(x:number,z:number){
  if(x< -15259||x> -15204||z< -489||z> -444)return false;
  const a=x+15227.004044,b=z+476.341735;
  const s=a*.65907085-b*.75208085,d=a*.75208085+b*.65907085;
  return s>=-34.37&&s<=14.68&&d>=-9.21+.031*s&&d<=6.99+.031*s;
}
export function parkingCourtTerrain(x:number,z:number,base:number):number{
  if(x> -18022&&x< -17893&&z>1215&&z<1340){
    const dx=x+17953.866433,dz=z-1289.326012;
    const s=dx*.51581821-dz*.85669807,d=dx*.85669807+dz*.51581821;
    // F004 1679462 and 1679532. The approach turns west around block 12.
    const outer=s< -1.5?10.96+1.229*s:s<2.78?9.10+1.104*(s+1.50):s<8.75?13.83+.668*(s-2.78):17.82+.0135*(s-8.75);
    const inner=s< -1.8?1.227*s-6.72:s<4?-8.93+1.715*(s+1.8):s<10?1.02+.587*(s-4):4.54+.012*(s-10);
    const porch=Math.max(Math.abs(s+2)-1.03,d+8.82);
    const t=Math.min((s+27.47)/6.54,(68.2-s)/12.7,(d-inner+3.34)/3.34,(outer+4.15-d)/4.15,porch);
    const grade=-.26-.059*Math.max(-4,s)+.0055*(d-8);
    return transition(base,grade,t);
  }
  if(x> -15267&&x< -15176&&z> -512&&z< -435){
    const dx=x+15227.004044,dz=z+476.341735;
    const s=dx*.65907085-dz*.75208085,d=dx*.75208085+dz*.65907085;
    // F004 1288513, 1288514. Fade to the existing turn-in at station 20.
    const edge=7.12+.031*s+Math.max(0,s-13)*2.1;
    const t=Math.min((s+36.2)/3.24,(23.78-s)/5.25,(d+10.1-.024*s)/1.79,(edge+1.20-d)/1.61);
    const bend=Math.max(0,Math.min(1,(s-5.6)/12.4));
    const grade=14.16+.026*s-.009*d+bend*(.56+.097*d);
    return transition(base,grade,t);
  }
  return base;
}
