import * as THREE from 'three';
import { APARTMENT, planApartment, type Footprint } from './buildingFaces';
import { BAM, mapleApartment, mapleBays, surveyedApartment } from './apartmentSurvey';
import { apartmentStorey, FACADE } from './facade';
import { rapidInfoOf } from './rapidBuildings';
import { planResidence, type SurfaceHeight } from './residencePlan';
import { applySurvey } from './residenceSurvey';
import { resolveEstateFace } from './resolvedEstatesFacade';

type Flat = number[];

function contour(p: Flat) {
  const ring: THREE.Vector2[] = [];
  for (let i = 0; i + 1 < p.length; i += 2) {
    if (i > 0 && p[i] === p[i-2] && p[i+1] === p[i-1]) continue;
    // 20 km 이상 떨어진 타일의 얇은 삼각형도 GPU와 같은 좌표로 방향을 정한다.
    ring.push(new THREE.Vector2(Math.fround(p[i]), Math.fround(p[i+1])));
  }
  if (ring.length > 1 && ring[0].equals(ring[ring.length - 1])) ring.pop();
  return ring;
}

/** SBLD 외곽과 중정에 각각 벽을 세운다. 벽의 u는 밖에서 볼 때 왼쪽, v는 위쪽이다. */
export function extrude(f: Flat, y0: number, y1: number, col: THREE.Color, r: () => number,
  fac: number[], minH: number, num = 0, slot = -1, foot: Footprint | null = null, lift = 0, ground?:SurfaceHeight) {
  if (f.length < 6 || y1 - y0 < .5) return null;
  const info = rapidInfoOf(f);
  const outer = contour(f), holes = info?.holes?.map(contour).filter(h => h.length >= 3) ?? [];
  if (outer.length < 3) return null;
  const height = y1 - y0;
  const apt = fac[0] === FACADE.APT;
  if (apt && info?.fl && minH < .5) {
    // 경사지의 기단·출입구 높이를 확정한 뒤 같은 값을 셰이더와 근접 부재에 보낸다.
    fac[1] = apartmentStorey(height + minH - lift, info.fl);
  }
  let label = apt && foot ? planApartment(foot, height) : -1;
  if (apt && foot && info?.title?.site==='메이플자이') {
    label = mapleApartment(foot,info.title.dong);
  } else if (apt && info?.title) {
    // 대장 동번호는 보존하되 사진으로 번호가 붙은 방향을 확인하지 못한 면에는 표기하지 않는다.
    label = -1;
  } else if (apt && foot && info?.dong) {
    const surveyed = surveyedApartment(foot, info.dong);
    if (surveyed >= 0) label = surveyed;
  }
  if (foot && info?.title) label = resolveEstateFace(foot, info.title, label);
  if (apt && foot) label=applySurvey(f,foot,label,info?.dong??num);
  if (foot && minH<.5 && (apt || fac[0]===FACADE.VILLA || fac[0]===FACADE.HOUSE)) {
    planResidence(foot,info,apt,fac[0]===FACADE.VILLA,height+minH-lift,fac[1],fac[2],y0-minH+lift,ground);
  }
  const dong = info?.dong ?? num;
  const ah: number[] = [];
  const pos: number[] = [], uv: number[] = [], colr: number[] = [];
  const af: number[] = [], as: number[] = [], an: number[] = [], at: number[] = [];
  const shade = apt ? 1 : .94 + r() * .08;
  const rr = col.r * shade, gg = col.g * shade, bb = col.b * shade;
  let u = 0;
  const wall = (pts: Flat, inner: boolean) => {
    const n = pts.length / 2 - Number(pts[0] === pts.at(-2) && pts[1] === pts.at(-1));
    if (n < 3) return;
    let area = 0;
    for (let i = 0; i < n; i++) {
      const j = ((i + 1) % n) * 2;
      area += pts[i*2] * pts[j+1] - pts[j] * pts[i*2+1];
    }
    const flip = (area < 0) !== inner;
    for (let i = 0; i < n; i++) {
      let a = 2 * i, b = 2 * ((i+1) % n);
      if (flip) [a,b] = [b,a];
      const ax = pts[a], az = pts[a+1], bx = pts[b], bz = pts[b+1];
      const length = Math.hypot(bx - ax, bz - az);
      if (length < .001) continue;
      const seg = inner ? null : foot?.faces[i];
      const ft = inner ? null : foot?.front?.face === i ? foot.front : foot?.corner?.face === i ? foot.corner : null;
      const showWindow = fac[0] === FACADE.SHOP && (seg?.score ?? 0) > 3;
      const faceNum = !apt ? 0 : inner ? APARTMENT.REAR : i === label && dong > 0 && seg?.paint !== BAM.PARTIAL && seg?.survey?.marker!==4 ? dong
        : seg?.apartment ?? (length < 2.55 ? APARTMENT.RETURN : APARTMENT.BAY);
      const title = apt ? i === label : !foot || (foot.front?.face ?? foot.primary) === i;
      const titleSlot = info?.manualWall ? -21 : seg?.paint ?? (!inner && title ? slot : -1);
      const bays=seg?.paint!==undefined ? mapleBays(seg.paint,0) : 0;
      const home=seg?.residence, entries=home?.entries;
      const plaque=home && seg?.sillNumber && faceNum>0 && !seg.survey && !info?.title;
      const slices=entries?.length||1;
      const pitch=apt && home?length/home.bays:bays?length/bays:fac[2];
      // A long rear elevation can have several independent lobbies. Keep the wall
      // coordinates, bay rhythm, title and material continuous through each split.
      let start=0;
      for(let s=0;s<slices;s++){
        const e=entries?.[s];
        const end=entries && e && s+1<slices?(e.u+entries[s+1].u)*.5:length;
        const x=start===0?ax:ax+(bx-ax)*start/length, z=start===0?az:az+(bz-az)*start/length;
        const X=end===length?bx:ax+(bx-ax)*end/length, Z=end===length?bz:az+(bz-az)*end/length;
        pos.push(X,y0,Z, x,y0,z, x,y1,z, X,y0,Z, x,y1,z, X,y1,Z);
        const aU=u+start,bU=u+end;
        uv.push(bU,0, aU,0, aU,height, bU,0, aU,height, bU,height);
        for (let k = 0; k < 6; k++) {
          colr.push(rr,gg,bb);
          af.push(fac[0],fac[1],pitch,fac[3]);
          as.push(u,length,height,minH-lift);
          an.push(faceNum);
          at.push(titleSlot, ft?.first ?? -1, ft?.count ?? 0, ft?.word ?? (showWindow ? -2 : -1));
          ah.push(home?home.period+8*home.finish+256*(plaque?6:home.marker):0,home?home.role*8+home.palette:0,e?Math.round(e.u*100):0,e?Math.round(200+e.rise*100):200);
        }
        start=end;
      }
      u+=length;
    }
  };
  wall(f, false);
  if (info?.holes) for (const hole of info.holes) wall(hole, true);
  if (!pos.length) return null;
  const walls = new THREE.BufferGeometry();
  walls.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  walls.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  walls.setAttribute('color', new THREE.Float32BufferAttribute(colr, 3));
  walls.setAttribute('aFac', new THREE.Float32BufferAttribute(af, 4));
  walls.setAttribute('aSeg', new THREE.Float32BufferAttribute(as, 4));
  walls.setAttribute('aNum', new THREE.Float32BufferAttribute(an, 1));
  walls.setAttribute('aTxt', new THREE.Float32BufferAttribute(at, 4));
  walls.setAttribute('aHome',new THREE.Uint16BufferAttribute(ah,4));
  walls.computeVertexNormals();

  // 외곽과 안뜰은 같은 정점 표를 공유한다. 안뜰 바닥과 관계없이 지붕은 그 위를 가리지 않는다.
  const tris = THREE.ShapeUtils.triangulateShape(outer, holes);
  const points = holes.length ? outer.concat(...holes) : outer;
  const rp: number[] = [], rc: number[] = [], rn: number[] = [], ruv: number[] = [], ri: number[] = [];
  // 항공자료의 지붕색은 호출측 rapidRoof가 덮어쓴다. 미관측 부분은 중성 콘크리트로 둔다.
  const color = new THREE.Color('#a7a6a1');
  for (const v of points) {
    rp.push(v.x, y1, v.y); rc.push(color.r, color.g, color.b); rn.push(0, 1, 0); ruv.push(v.x, v.y);
  }
  for (const [i,j,k] of tris) {
    const a = points[i], b = points[j], c = points[k];
    const ny = (b.y - a.y) * (c.x - a.x) - (b.x - a.x) * (c.y - a.y);
    if (ny > 0) ri.push(i,j,k);
    else if (ny < 0) ri.push(i,k,j);
  }
  const roof = new THREE.BufferGeometry();
  roof.setAttribute('position', new THREE.Float32BufferAttribute(rp, 3));
  roof.setAttribute('color', new THREE.Float32BufferAttribute(rc, 3));
  roof.setAttribute('normal', new THREE.Float32BufferAttribute(rn, 3));
  roof.setAttribute('uv', new THREE.Float32BufferAttribute(ruv, 2));
  roof.setIndex(ri);
  return { walls, roof };
}
