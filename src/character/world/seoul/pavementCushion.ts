import { ShapeUtils, Vector2 } from 'three';
import { drapeGround } from './pavementGeometry';

// C4 records include skew ends and repeated closing vertices. A PCA of all
// vertices biases the arch towards densely surveyed edges. Use the minimum
// enclosing frame for the UV axis only. Never expand paint to that rectangle.
type Pt = [number,number];
export function cushionMesh(poly: Pt[], bearing: number | null, step: number, base: (x:number,z:number)=>number) {
  const ring: Vector2[] = [];
  for (const [x,z] of poly) {
    if (!ring.length || ring[ring.length-1].x!==x || ring[ring.length-1].y!==z) ring.push(new Vector2(x,z));
  }
  if (ring.length>1 && ring[0].equals(ring[ring.length-1])) ring.pop();
  if (ring.length<3) return;
  const origin=ring[0];
  const frame=(angle:number) => {
    const dx=Math.cos(angle), dz=Math.sin(angle);
    let lo=Infinity,hi=-Infinity,left=Infinity,right=-Infinity;
    for(const p of ring) {
      const x=p.x-origin.x,z=p.y-origin.y;
      const u=x*dx+z*dz, v=-x*dz+z*dx;
      lo=Math.min(lo,u);hi=Math.max(hi,u);left=Math.min(left,v);right=Math.max(right,v);
    }
    return {angle,dx,dz,lo,hi,left,right,area:(hi-lo)*(right-left)};
  };
  let f=frame(0);
  for(let i=0;i<ring.length;i++){
    const a=ring[i],b=ring[(i+1)%ring.length];
    const q=frame(Math.atan2(b.y-a.y,b.x-a.x));
    if(q.area<f.area)f=q;
  }
  if(f.hi-f.lo>f.right-f.left)f=frame(f.angle+Math.PI/2);
  if(bearing!=null&&Number.isFinite(bearing)){
    const hint=bearing*Math.PI/180-Math.PI/2;
    if(Math.abs(Math.sin(hint-f.angle))>.75 && f.right-f.left<1.4*(f.hi-f.lo))f=frame(f.angle+Math.PI/2);
    if(Math.cos(hint-f.angle)<0)f=frame(f.angle+Math.PI);
  }
  const span=f.hi-f.lo;
  if(span<.01)return;
  const station=(x:number,z:number)=>(x-origin.x)*f.dx+(z-origin.y)*f.dz-f.lo;
  const y=(x:number,z:number)=>base(x,z)+.008+.088*Math.sin(Math.PI*station(x,z)/span);
  const pos:number[]=[], uvs:number[]=[];
  const emit=(q:number[][])=>{
    for(let i=2;i<q.length;i++){
      const a=q[0],b=q[i-1],c=q[i];
      const signed=(b[0]-a[0])*(c[2]-a[2])-(b[2]-a[2])*(c[0]-a[0]);
      if(Math.abs(signed)<1e-9)continue;
      for(const p of signed<0?[a,b,c]:[a,c,b]){
        const [x,h,z]=p;
        pos.push(x,h,z);
        uvs.push(station(x,z)/4, (-(x-origin.x)*f.dz+(z-origin.y)*f.dx-f.left)/2);
      }
    }
  };
  const clip=(p: number[][], d:number, sign:number)=>{
    const out:number[][]=[];
    if(!p.length)return out;
    let a=p[p.length-1],t=sign*(station(a[0],a[2])-d);
    for(const b of p){
      const s=sign*(station(b[0],b[2])-d);
      if((t>0&&s<0)||(t<0&&s>0)){
        const x=a[0]+t/(t-s)*(b[0]-a[0]), z=a[2]+t/(t-s)*(b[2]-a[2]);
        out.push([x,y(x,z),z]);
      }
      if(s>=0)out.push(b);
      a=b;t=s;
    }
    return out;
  };
  for(const tri of ShapeUtils.triangulateShape(ring,[])){
    const pts=tri.map(i=>[ring[i].x,y(ring[i].x,ring[i].y),ring[i].y]);
    for(let j=0;j<10;j++){
      let q=j===0?pts:clip(pts,span*j/10,1);
      if(j!==9)q=clip(q,span*(j+1)/10,-1);
      if(q.length>2)drapeGround(q,y,emit,step);
    }
  }
  return pos.length?{pos,uvs}:undefined;
}
