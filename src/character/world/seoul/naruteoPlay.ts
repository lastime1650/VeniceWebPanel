import * as THREE from 'three';
import {mergeGeometries} from 'three/addons/utils/BufferGeometryUtils.js';
import {pbrMaterial} from '../../render/realism';
import {naruteoPoint as xy,dx,dz} from './naruteoSurvey';

// East of the new street. Seen in pan-060/104/149 on 2026-07-01.
// Dimensions are estimates from the three bearings, the grade, and the 201 outline.
// The equipment is grouped under the chunk containing the main timber structure.
type H=(x:number,z:number)=>number;
function palette(){
  const solid=(color:number)=>new THREE.MeshStandardMaterial({color,roughness:.61});
  return {
    path:pbrMaterial('paver',1.94,{gray:.88,normalScale:.67}),
    lawn:pbrMaterial('grass',2.48,{normalScale:.67}),
    pale:pbrMaterial('wallConcrete',1.8,{gray:.24,normalScale:.58}),
    wood:pbrMaterial('wood',2.6,{gray:.24,normalScale:.65,tint:0xf2d8b9}),
    deck:pbrMaterial('wood',1.33,{tint:0x9c6c48}),
    cream:solid(0xdac6ae),frame:solid(0xe1ded5),tube:solid(0x835144),
    pad:pbrMaterial('concrete',2.4,{tint:0xefaf77,roughness:.91,normalScale:.37}),
    shade:solid(0x402f27),
  };
}
let mats:ReturnType<typeof palette>|undefined;
export function maplePlayground(g:THREE.Group,H:H){
  const m=mats??=palette(),parts=new Map<THREE.Material,THREE.BufferGeometry[]>();
  const add=(mat:THREE.Material,o:THREE.BufferGeometry)=>{
    const group=parts.get(mat)??[];
    group.push(o);parts.set(mat,group);
  };
  const theta=Math.atan2(-dz,dx),[cx,cz]=xy(.25,17),datum=H(cx,cz)+.63;
  const point=(s:number,u:number,h:number)=>{
    const [x,z]=xy(s,u);return new THREE.Vector3(x,datum+h,z);
  };
  const box=(mat:THREE.Material,s:number,u:number,h:number,w:number,d:number,height:number)=>{
    const v=point(s,u,h);
    add(mat,new THREE.BoxGeometry(w,height,d).rotateY(theta).translate(v.x,v.y,v.z));
  };
  const beam=(mat:THREE.Material,a:THREE.Vector3,b:THREE.Vector3,r:number,rect=false)=>{
    const vec=b.clone().sub(a),len=vec.length(),mid=a.clone().lerp(b,.5);
    const geo=rect?new THREE.BoxGeometry(r,len,r*.58):new THREE.CylinderGeometry(r,r,len,8);
    geo.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),vec.normalize()));
    add(mat,geo.translate(mid.x,mid.y,mid.z));
  };
  const skin=(mat:THREE.Material,s0:number,s1:number,u0:number,u1:number,height:number)=>{
    const n=Math.ceil(s1-s0),q=Math.ceil(u1-u0);
    const o=new THREE.PlaneGeometry(s1-s0,u1-u0,n,q).rotateX(-Math.PI/2);
    const a=o.getAttribute('position');
    for(let i=0;i<a.count;i++){
      const [x,z]=xy((s0+s1)*.5+a.getX(i),(u0+u1)*.5+a.getZ(i));
      a.setXYZ(i,x,H(x,z)+height,z);
    }
    o.computeVertexNormals();add(mat,o);
  };
  // Paved path behind the street hedge, planted shoulder and raised play mat.
  skin(m.path,-8.1,31,4.48,7.47,.255);
  skin(m.lawn,-7.6,29,7.47,11.22,.24);
  skin(m.lawn,-5,32,2.945,4.48,.292);
  skin(m.lawn,-19,25,11.2,31,.117);
  skin(m.path,-15,-8.1,4.48,24,.251);
  box(m.pad,.3,17.64,-.378,23.54,12.84,.756);
  box(m.pale,4.4,11.19,-.165,15.4,.36,.97);
  box(m.pale,-4.68,11.19,-.267,2.92,.36,.723);
  const polar=(angle:number,r:number,y:number)=>point(.25+r*Math.cos(angle),17+r*Math.sin(angle),y);
  // Flared slatted basket, upper deck and open crown. The entry is on the east.
  const ring=(r:number,h:number,size:number)=>{
    add(m.wood,new THREE.TorusGeometry(r,size,8,64).rotateX(Math.PI/2).translate(cx,datum+h,cz));
  };
  for(const [r,y] of [[2.02,.16],[2.27,1.86],[2.53,3.29],[1.78,3.65],[2.76,4.76]])ring(r,y,.072);
  for(let i=0;i<76;i++){
    const t=i*Math.PI/38;
    if(Math.sin(t)<.977&&!(Math.cos(t)<-.91&&Math.sin(t)<0)){
      beam(m.wood,polar(t,2,.02),polar(t,2.58,3.44),.146,true);
    }
    if(i%2===0)beam(m.wood,polar(t,1.61,3.16),polar(t,2.84,4.81),.112,true);
  }
  add(m.deck,new THREE.CylinderGeometry(2.23,2.23,.19,48).translate(cx,datum+1.82,cz));
  // Circular openings on the front with a raised rim.
  for(const [a,h] of [[-1.67,.93],[-1.31,.87],[-1.33,.39],[-1.94,.44]]){
    const normal=new THREE.Vector3(Math.cos(a)*dx-Math.sin(a)*dz,-.16,Math.cos(a)*dz+Math.sin(a)*dx).normalize();
    const v=polar(a,2.132+h*.17,h),q=new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,0,1),normal);
    add(m.shade,new THREE.CircleGeometry(.153,20).applyQuaternion(q).translate(v.x,v.y,v.z));
    add(m.wood,new THREE.TorusGeometry(.179,.034,7,24).applyQuaternion(q).translate(v.x,v.y,v.z));
  }
  const curve=new THREE.CatmullRomCurve3([point(-1.82,16.85,2.15),point(-3.27,16.65,2.09),
    point(-6.15,16.39,1.24),point(-8.06,16.25,.63),point(-9.01,16.08,.58)]);
  for(let i=0;i<7;i++){
    const geo=new THREE.TubeGeometry(new THREE.CatmullRomCurve3(Array.from({length:7},(_,k)=>curve.getPoint((i+k/6)/7))),9,.451,22,false);
    add(i%2?m.tube:m.cream,geo);
    const v=curve.getPoint(i/7),dir=curve.getTangent(i/7);
    add(m.tube,new THREE.TorusGeometry(.455,.024,6,22).applyQuaternion(new THREE.Quaternion().setFromUnitVectors(
      new THREE.Vector3(0,0,1),dir)).translate(v.x,v.y,v.z));
  }
  for(const s of [-3.8,-7.14])for(const side of [-1,1])
    beam(m.frame,point(s,16.5+side*.92,.03),point(s,16.5+side*.22,s===-3.8?1.76:.68),.043);
  // Inclined slatted footbridge, side rails and the smaller slide.
  for(let i=0;i<=28;i++){
    const s=2.06+.211*i,y=1.88-i*.039;
    box(m.deck,s,17.32,y,.204,1.48,.112);
    if(i%2===0)for(const side of [-1,1])
      beam(m.frame,point(s,17.32+side*.66,y),point(s,17.32+side*.66,y+1.03),.031);
  }
  for(const j of [-1,1]){
    const u=17.32+j*.66;
    beam(m.frame,point(2.04,u,2.92),point(8.1,u,1.79),.052);
    for(const s of [7.86,9.86])beam(m.frame,point(s,u,.01),point(s,u,2.38),.058);
    beam(m.frame,point(7.86,u,2.38),point(9.86,u,2.38),.056);
    beam(m.tube,point(9.65,17.32+j*.42,.84),point(11.65,17.32+j*.42,.17),.09);
  }
  box(m.deck,8.92,17.32,.761,2.17,1.49,.165);
  for(let i=0;i<24;i++)box(m.tube,9.65+i*.0835,17.32,.74-i*.029,.11,.81,.07);
  for(const [mat,rows] of parts){
    // Use one vertex format for planes, tubes and custom rails.
    const flat=rows.map(o=>o.index?o.toNonIndexed():o);
    const geo=mergeGeometries(flat,false);
    rows.forEach(o=>o.dispose());flat.forEach((o,j)=>{if(o!==rows[j])o.dispose()});
    const mesh=new THREE.Mesh(geo,mat);
    mesh.name='hd-naruteo-yard';mesh.castShadow=mesh.receiveShadow=true;g.add(mesh);
  }
}
