/** Grounded planting at the Eungam-ro / Eunpyeong-ro intersection. */
import * as THREE from 'three';
import { treeGeo, treeVariantAt } from './trees';
import { treeField, formAsset, type FieldTree } from './treeModels';
import { addUnderstory, updateEstateGarden, type Understory } from './estateGardenPlants';
import { gardenMaterials, Patch, type H, type V } from './estateGardenKit';
import { X, Z, street, pines, outlines, equipment, strips, type XY } from './districtGreenSurvey';
import { seoreung, hedges } from './districtGreenSeoreung';
import { hospitalFront, hospitalRim, hospitalRise, hospitalTrees } from './districtGreenHospital';

type Guard = (x: number, z: number, pad: number) => boolean;
const walk = .26, soilTop = walk + .074, rimTop = soilTop + .043;
const byChunk = new WeakMap<THREE.Group, THREE.Group>();
const same = (x: number, z: number, a: number, b: number) => Math.abs(a-x) < .004 && Math.abs(b-z) < .004;

// Apply before all existing HD, sight line, building and street furniture checks.
export function districtTree(x: number, z: number): XY | undefined {
  if (z < -11300 && z > -11400 && x > -16900 && x < -16800) {
    for (const [a,b,u,v] of seoreung) if (same(x,z,a,b)) return [u,v];
  }
  if (x < -17074 || x > -16943 || z < -10881 || z > -10806) return;
  for (const [a,b,u,v] of street) if (same(x,z,a,b)) return [u,v];
}

export function districtCrown(x: number, z: number) {
  if (z < -11300 && z > -11400 && x > -16900 && x < -16800) {
    for (const [,,a,b,h,cw] of seoreung) if (h && same(x,z,a,b)) return {h,cw};
  }
  if (x < -17074 || x > -16943 || z < -10881 || z > -10806) return;
  // OA-23040 marks this corner '공분'. Limit the oversized fallback crown
  // to the visible profile. No additional trunk or species is inferred.
  if (same(x,z,-17026.2,-10848.7)) return {h:7.16,cw:2.62};
  for (const [,,a,b,h,cw] of street) if (same(x,z,a,b)) return {h,cw};
  for (const [u,v,h,cw] of pines) if (same(x,z,X+u,Z+v)) return {h,cw};
}

// Returning trunks to the normal obstacle list gives them collision, streaming,
// trunk clearances, and the same species LOD path as the other street trees.
export function districtIslandTrees(x0: number, z0: number, size: number) {
  const rows: {x: number; z: number; r: number; k: number; name: string}[] = [];
  if (x0===-17000 && z0===-11400 && size===200) {
    for(const {x,z,k} of hospitalTrees) rows.push({x,z,r:.27,k,name:'최원호병원 석재 화단 교목'});
    return rows;
  }
  if (x0 >= X || x0+size < X-11 || z0 >= Z || z0+size < Z-24) return rows;
  for (const [u,v] of pines) {
    const x = X+u, z = Z+v;
    if (x >= x0 && z >= z0 && x < x0+size && z < z0+size)
      rows.push({x,z,r:.35,k:4,name:'본서부병원앞 교통섬 소나무'});
  }
  return rows;
}

// The two ginkgos beside the utility pole have a clear lower trunk in the
// July view. Leaves on the original meshes started 0.5 m above the pavement.
// Preserve the root, all XZ coordinates, total height and species. Stretch only
// the stem, mapping the crown into the remaining height in both mesh LODs.
function raisedGinkgo(g: THREE.Group, t: FieldTree) {
  const field = treeField(formAsset('ginkgo',t.x,t.z), [t], {
    tiers:[{lod:0,r:30,max:1},{lod:1,r:45,max:1}]
  });
  field.userData.districtPruned=true;
  field.addEventListener('childadded', ({child}) => {
    if (!(child instanceof THREE.InstancedMesh) || !/^tree\d+:/.test(child.name)) return;
    const crown=field.userData.crownBox;
    if (!crown?.H0) return;
    const geo=child.geometry.clone();
    geo.userData={...geo.userData,shared:false};
    const {position:p,normal:n,uv}=geo.attributes;
    const fork=crown.H0*.072, target=crown.H0*.315;
    const rise=target/fork, slope=(crown.H0-target)/(crown.H0-fork);
    const normal=new THREE.Vector3(), bark=child.name.endsWith(':branches');
    for(let i=0; i<p.count; i++){
      const y=p.getY(i), h=y<fork ? y*rise : target+(y-fork)*slope;
      p.setY(i,h);
      normal.set(n.getX(i),n.getY(i)/(y<fork ? rise : slope),n.getZ(i)).normalize();
      n.setXYZ(i,normal.x,normal.y,normal.z);
      if (bark) uv.setY(i,Math.hypot(h,Math.hypot(p.getX(i),p.getZ(i))*THREE.MathUtils.smoothstep(h,.8,3.2))/1.34);
    }
    geo.computeBoundingSphere();
    geo.computeBoundingBox();
    if (!bark && child.name.startsWith('tree0:')) {
      const bounds=geo.boundingBox!;
      crown.cy=(bounds.min.y+bounds.max.y)*.5;
      crown.hy=(bounds.max.y-bounds.min.y)*.5;
    }
    child.geometry=geo;
  });
  g.add(field);
}

// The site photos show high, open trunks and layered horizontal crowns.
// Keep these five on trees.ts's Korean garden pine mesh at every distance.
// The ordinary pine impostor has a full conical crown. Only use trunks that
// survived normal collision checks, and leave them in the obstacle index.
export function addDistrictPines<T extends {x:number; z:number; k?:number}>(
  g: THREE.Group, trees: T[], H: H, materials: THREE.Material[]
) {
  let used: Set<T> | undefined;
  const variants = new Map<number, FieldTree[]>();
  for (const t of trees) {
    const {x,z} = t;
    if ((t.k===8 || t.k===6) && x>-16900 && x<-16860 && z>-11340 && z<-11312) {
      const specimen=hospitalTrees.find(p=>p.k===t.k && same(x,z,p.x,p.z));
      if (specimen) {
        const variant=treeVariantAt(x,z), key=t.k*4+variant;
        const entries=variants.get(key)??[];
        entries.push({x,z,ry:variant*1.37,h:specimen.h,cw:specimen.cw,
          y:H(x,z)+soilTop+hospitalRise-.085});
        variants.set(key,entries);
        (used??=new Set()).add(t);
        continue;
      }
    }
    if (t.k===1 && (same(x,z,-17023.8,-10873.7) || same(x,z,-17023.3,-10880.2))) {
      const {h,cw}=districtCrown(x,z)!;
      raisedGinkgo(g,{x,z,y:H(x,z),h,cw,ry:treeVariantAt(x,z)*1.79});
      (used??=new Set()).add(t);
      continue;
    }
    if (t.k!==4 || x<X-11 || x>=X || z<Z-24 || z>Z-10) continue;
    const row=pines.find(([u,v])=>same(x,z,X+u,Z+v));
    if (!row) continue;
    (used??=new Set()).add(t);
    const variant=treeVariantAt(x,z), ry=Math.atan2(z-Z,x-X)+variant*1.79;
    const entries=variants.get(variant)??[];
    entries.push({x,z,ry,h:row[2],cw:row[3],y:H(x,z)+walk-.055});
    variants.set(variant,entries);
  }
  if (!variants.size) return used;
  // The third cell contains the darkened CC0 pine_tree_01 twig photograph.
  // Reuse the estate pine calibration, excluding the broadleaf tint and
  // baked vertex shade. Keep the common atlas, bark and all other trees intact.
  const pineMaterials=materials.slice();
  if (materials[1] instanceof THREE.MeshStandardMaterial) {
    const leaf=materials[1].clone();
    leaf.name='district-green/pine-needles';
    leaf.color.setRGB(.88,1.56,.96);
    leaf.vertexColors=false;
    leaf.alphaTest=.27;
    leaf.alphaToCoverage=true;
    pineMaterials[1]=leaf;
    (g.userData.extra??={mats:[],tex:[]}).mats.push(leaf);
  }
  for (const [key,entries] of variants) {
    const kind=key<4 ? 4 : Math.floor(key/4);
    const geo=treeGeo(kind,key%4);
    if (!geo.boundingBox) geo.computeBoundingBox();
    const box=geo.boundingBox!, H0=box.max.y, C0=(box.max.x-box.min.x+box.max.z-box.min.z)*.5;
    const field=new THREE.Group(), mesh=new THREE.InstancedMesh(geo,kind===6 ? materials : pineMaterials,entries.length);
    field.name=kind===4 ? 'district-green/pine' : 'district-green/hospital-tree';
    field.userData.fieldTrees=entries;
    // Crown bounds only, excluding the exposed trunk. Retain the standard
    // tree0 prefix so the scene exporter can enumerate every mesh instance.
    const pos=geo.getAttribute('position'), leaves=geo.groups[1], index=geo.getIndex();
    let low=H0;
    for (let i=leaves.start; i<leaves.start+leaves.count; i++)
      low=Math.min(low,pos.getY(index ? index.getX(i) : i));
    field.userData.crownBox={cy:(low+H0)*.5,hy:(H0-low)*.5,hx:C0*.5,H0,C0};
    mesh.name='tree0:'+field.name;
    const m=new THREE.Matrix4(), s=new THREE.Vector3();
    entries.forEach(({x,y,z,h,cw,ry},i)=>{
      m.makeRotationY(ry).scale(s.set(cw/C0,h/H0,cw/C0)).setPosition(x,y,z);
      mesh.setMatrixAt(i,m);
    });
    mesh.castShadow=mesh.receiveShadow=true;
    field.add(mesh);
    g.add(field);
  }
  return used;
}

// Signed distance to an actual bed. A negative result also excludes its
// equipment opening. The same test gates the close-range leaves and shoots.
function clearance(rings: XY[][], u: number, v: number) {
  let inside = false, d2 = Infinity;
  for (const ring of rings) for (let i=0, j=ring.length-1; i<ring.length; j=i++) {
    const [a,b] = ring[j], [c,d] = ring[i], du = c-a, dv = d-b;
    if ((b>v) !== (d>v) && u < a+(v-b)*du/dv) inside = !inside;
    const t = Math.max(0,Math.min(1,((u-a)*du+(v-b)*dv)/(du*du+dv*dv)));
    d2 = Math.min(d2,(u-a-t*du)**2+(v-b-t*dv)**2);
  }
  return (inside ? 1 : -1)*Math.sqrt(d2);
}

function bedMesh(rings: XY[][], soil: Patch, stone: Patch, H: H, rise=0) {
  const earth=soilTop+rise, cap=rimTop+rise, base=rise ? -.15 : walk-.026;
  const loops = rings.map(r => r.map(([u,v]) => new THREE.Vector2(X+u,Z+v)));
  const faces = THREE.ShapeUtils.triangulateShape(loops[0],loops.slice(1)), points = loops.flat();
  type P = THREE.Vector2;
  const pos = (a: P, lift: number): V => [a.x,H(a.x,a.y)+lift,a.y];
  // Split the longest side in world space. Adjacent faces sample exactly the
  // same edge midpoints, including across a slope in the HD pavement.
  const fill = (a: P, b: P, c: P) => {
    const ab = a.distanceToSquared(b), bc = b.distanceToSquared(c), ca = c.distanceToSquared(a);
    if (Math.max(ab,bc,ca) <= .81) {
      soil.tri(pos(a,earth),pos(c,earth),pos(b,earth));
      return;
    }
    if (bc > ab && bc >= ca) [a,b,c] = [b,c,a];
    else if (ca > ab) [a,b,c] = [c,a,b];
    const m = a.clone().lerp(b,.5);
    fill(a,m,c);
    fill(m,b,c);
  };
  for (const [a,b,c] of faces) fill(points[a],points[b],points[c]);
  for (const ring of loops) {
    const normals = ring.map((a,i) => {
      const b = ring[(i+1)%ring.length];
      return new THREE.Vector2(a.y-b.y,b.x-a.x).normalize();
    });
    const inner = ring.map((a,i) => {
      const next = normals[i], before = normals[(i+ring.length-1)%ring.length];
      return a.clone().addScaledVector(next.clone().add(before),.127/Math.max(.55,1+next.dot(before)));
    });
    for (let i=0; i<ring.length; i++) {
      const j = (i+1)%ring.length, n = Math.ceil(ring[i].distanceTo(ring[j])/.86);
      for (let k=0; k<n; k++) {
        const segment = (r: P[], t: number) => r[i].clone().lerp(r[j],t);
        const a=segment(ring,k/n), b=segment(ring,(k+1)/n);
        const c=segment(inner,(k+1)/n), d=segment(inner,k/n);
        const A=pos(a,cap), B=pos(b,cap), C=pos(c,cap), D=pos(d,cap);
        stone.quad(A,D,C,B);
        if (rise) {
          const inset=(u: P,v: P)=>u.clone().lerp(v,.008);
          const a0=inset(a,b).lerp(d,.095), b0=inset(b,a).lerp(c,.095);
          const ll=pos(a0,cap-.079), rr=pos(b0,cap-.079);
          stone.quad(A,B,rr,ll);
          stone.quad(ll,rr,pos(b0,base),pos(a0,base));
          stone.quad(A,ll,pos(a0,base),pos(a,base));
          stone.quad(rr,B,pos(b,base),pos(b0,base));
        } else stone.quad(A,B,pos(b,base),pos(a,base));
        stone.quad(D,pos(d,earth-.056),pos(c,earth-.056),C);
      }
    }
  }
}

function shrubStrips(i: number, rings: XY[][], beds: Understory[], H: H, blocked: Guard) {
  const support = (x: number, z: number, pad=0) =>
    clearance(rings,x-X,z-Z) > .14+pad ? H(x,z)+soilTop : NaN;
  for (const [a,b,c,d,width,height] of strips[i]) {
    const n = Math.ceil(Math.hypot(c-a,d-b)/(width*.69));
    for (let k=0; k<=n; k++) {
      const u=a+(c-a)*k/n, v=b+(d-b)*k/n, x=X+u, z=Z+v;
      const diameter = Math.min(width,1.8*(clearance(rings,u,v)-.14));
      if (diameter < .49 || blocked(x,z,.31) ||
          beds.some(t => Math.hypot(t.x-x,t.z-z)<(diameter+t.d)*.21)) continue;
      const ry = Math.atan2(d-b,c-a)+k*2.39996;
      beds.push({x,z,y:support(x,z),support,d:diameter,h:height*(.94+.11*Math.cos(ry)),ry,form:8});
    }
  }
}

export function buildDistrictGreen(g: THREE.Group, x0: number, z0: number, size: number, H: H, blocked: Guard) {
  if (x0===-17000 && z0===-11400 && size===200 && !byChunk.has(g)) {
    const plants: Understory[]=[];
    const ground=(x:number,z:number)=>H(x,z)+walk;
    for (const [ax,az,bx,bz,h] of hedges) {
      const n=Math.ceil(Math.hypot(bx-ax,bz-az)/.33);
      const ry=Math.atan2(bz-az,bx-ax);
      for(let i=0;i<=n;i++){
        const x=ax+(bx-ax)*i/n, z=az+(bz-az)*i/n;
        if (blocked(x,z,.38) || seoreung.some(([,,u,v])=>Math.hypot(u-x,v-z)<.77)) continue;
        plants.push({x,z,y:ground(x,z),d:.95,h:h+.19+.034*Math.cos(i*1.8),ry:ry+i*2.39,form:8,support:ground});
      }
    }
    const group=new THREE.Group(), soil=new Patch(), stone=new Patch(), mats=gardenMaterials();
    group.name='district-green/seoreung';
    const curb=plants.length;
    const rim:XY[][]=[hospitalRim.map(([x,z]):XY=>[x-X,z-Z])];
    const support=(x:number,z:number,pad=0)=>clearance(rim,x-X,z-Z)>.14+pad
      ? H(x,z)+soilTop+hospitalRise : NaN;
    stone.rockAngle=.33;
    bedMesh(rim,soil,stone,H,hospitalRise);
    soil.put(group,'district-green/hospital-soil',mats.soil);
    stone.put(group,'district-green/hospital-granite',mats.kerb,true);
    hospitalFront(group,H,plants,support);
    group.userData.districtGreen={shrubs:plants.length,curb,bed:plants.length-curb};
    if (plants.length) addUnderstory(group,plants,ground);
    byChunk.set(g,group);
    g.add(group);
    return;
  }
  if (x0 >= X+20 || x0+size <= X-14 || z0 >= Z-7 || z0+size <= Z-31 || byChunk.has(g)) return;
  const soil = new Patch(), kerb = new Patch(), beds: Understory[] = [], ids: number[] = [];
  kerb.rockAngle = .26;
  for (const [i,outline] of outlines.entries()) {
    const x=X+outline[0][0], z=Z+outline[0][1];
    if (x<x0 || x>=x0+size || z<z0 || z>=z0+size) continue;
    const rings = i===0 ? [outline,equipment] : [outline];
    bedMesh(rings,soil,kerb,H);
    shrubStrips(i,rings,beds,H,blocked);
    ids.push(i);
  }
  if (!ids.length) return;
  const group = new THREE.Group(), mat = gardenMaterials();
  group.name = 'district-green/bonseobu';
  group.userData.districtGreen = {ids, shrubs:beds.length};
  soil.put(group,'district-green/soil',mat.soil);
  kerb.put(group,'district-green/granite',mat.kerb,true);
  // Separate group because addUnderstory has one entry per group. The
  // neighbouring apartment plantings must retain their existing LOD state.
  if (beds.length) addUnderstory(group,beds);
  byChunk.set(g,group);
  g.add(group);
}

export function updateDistrictGreen(g: THREE.Group | null | undefined, camera: THREE.Vector3) {
  const group = g && byChunk.get(g);
  if (group) updateEstateGarden(group,camera);
}
