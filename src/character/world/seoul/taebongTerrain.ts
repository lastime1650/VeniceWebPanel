// The 5 m DTM follows the green deck. Restore the road under it between
// the unobstructed approaches and feather the correction outside the verge.
const a=45.88*Math.PI/180,dx=Math.sin(a),dz=-Math.cos(a);
export function taebongTreeConflict(x:number,z:number){
  if(x< -8090||x> -7970||z<4238||z>4370)return false;
  const X=x+8109.96315189,Z=z-4384.4581332;
  const s=X*dx+Z*dz,u=Z*dx-X*dz;
  return s>101.6&&s<138.4&&u>-39&&u<26;
}
export function taebongTerrain(x:number,z:number,h:number){
  if(x< -8090||x> -7970||z<4238||z>4370)return h;
  const X=x+8109.96315189,Z=z-4384.4581332;
  const s=X*dx+Z*dz,u=Z*dx-X*dz;
  const k=Math.min(1,(s-70)/29,(164-s)/24,(u+34)/11,(22-u)/11);
  if(k<=0)return h;
  const profile=-3.89+.005*(s-116)-.015*(u+6);
  return h+(profile-h)*k*k*(3-2*k);
}
