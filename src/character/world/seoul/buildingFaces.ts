// 건물의 벽 순서는 extrude와 같다. u는 바깥에서 본 왼쪽, n은 벽 바깥.
import type { WallSurvey } from './residenceSurvey';
import type { ResidentialWall } from './residencePlan';
import { sampleField, SW, type StreetField } from './streetField';

type Point = { x: number; z: number };
type Road = { ax: number; az: number; bx: number; bz: number; w: number; car: boolean; kind: string };
type Outline = { pts: number[]; bb: number[] };
export type BuildingFace = {
  x: number; z: number; ux: number; uz: number; nx: number; nz: number;
  length: number; clear: boolean; score: number;
  apartment?: number;
  bayRun?: number;
  sillNumber?: boolean;
  paint?: number;
  residence?: ResidentialWall;
  survey?: WallSurvey;
};
export type Front = { face: number; first: number; count: number; word: number; indices: number[] };
export type Footprint = { faces: BuildingFace[]; area: number; primary: number; front: Front | null; corner: Front | null; access?: Pick<FrontageIndex,'occupied'> };

const CELL = 24;
function bucket(x: number, z: number) { return Math.floor(x / CELL) * 65536 + Math.floor(z / CELL); }
function index<T>(buckets: Map<number, T[]>, v: T, x0: number, z0: number, x1: number, z1: number) {
  for (let i = Math.floor(x0 / CELL); i <= Math.floor(x1 / CELL); i++)
    for (let j = Math.floor(z0 / CELL); j <= Math.floor(z1 / CELL); j++) {
      const k = i * 65536 + j, list = buckets.get(k);
      if (list) list.push(v); else buckets.set(k, [v]);
    }
}
export function inside(f: number[], x: number, z: number) {
  let hit = false;
  for (let i = 0, j = f.length - 2; i < f.length; j = i, i += 2) {
    const a = f[i + 1], b = f[j + 1];
    if ((a > z) !== (b > z) && x < f[i] + (f[j] - f[i]) * (z - a) / (b - a)) hit = !hit;
  }
  return hit;
}
export function atFace(f: BuildingFace, u: number, d: number): Point {
  return { x: f.x + f.ux * u + f.nx * d, z: f.z + f.uz * u + f.nz * d };
}

// aNum: 양수는 해당 동의 번호가 적힐 한 면, 나머지는 아래 입면 구분.
export const APARTMENT = { BAY: 0, END: -1, REAR: -2, RETURN: -3 } as const;

/** inferred — 수치지도 외곽의 장변과 그 양 끝을 찾는다. 작은 꺾임마다 측벽을 만들지 않는다.
 *  판상형은 양 끝 외벽, 탑상·꺾인 동은 밖으로 열린 짧은 면 중 한 곳을 동명 후보로 삼는다.
 *  동번호의 출처와 표시 면 추정은 별개다. 단지별 실측 시 추정 면을 교체한다. */
// Follow the plan around narrow setbacks between neighbouring balconies.
// A long row of bays can lie perpendicular to the single longest wall,
// especially on L-shaped or articulated blocks. Such a row is not a gable.
function bayRuns(faces:BuildingFace[]){
  const n=faces.length;
  for(let i=0;i<n;i++){
    const f=faces[i];
    if(f.length<2.55)continue;
    let run=f.length;
    for(const turn of [-1,1]){
      let offsets=0;
      for(let j=1;j<=Math.min(14,n-1);j++){
        const a=faces[(i+turn*j+n)%n];
        const dot=f.nx*a.nx+f.nz*a.nz;
        if(dot>.964){
          const cross=(a.x-f.x)*f.nx+(a.z-f.z)*f.nz;
          if(Math.abs(cross)>1.96)break;
          run+=a.length*dot;offsets=0;
        }else if(Math.abs(dot)<.29 && a.length<=1.77 && (offsets+=a.length)<=1.87)continue;
        else break;
      }
    }
    f.bayRun=run;
  }
}
export function planApartment(plan: Footprint, height: number) {
  const { faces } = plan;
  if (!faces.length) return -1;
  bayRuns(faces);
  const axis = faces.reduce((a, b) => a.length >= b.length ? a : b);
  const along = (f: BuildingFace) => f.x * axis.ux + f.z * axis.uz;
  const across = (f: BuildingFace) => f.x * axis.nx + f.z * axis.nz;
  let lo = Infinity, hi = -Infinity, back = Infinity, front = -Infinity;
  for (const f of faces) {
    const x = along(f), z = across(f);
    lo = Math.min(lo, x); hi = Math.max(hi, x);
    back = Math.min(back, z); front = Math.max(front, z);
  }
  const slab = hi - lo > 1.32 * (front - back);
  let label = -1, best = -Infinity, small=-1, smallScore=-Infinity;
  for (let i = 0; i < faces.length; i++) {
    const f = faces[i];
    const a = along(f), dot = f.nx * axis.ux + f.nz * axis.uz;
    // A broad exposed face on an L- or T-shaped tower is often a full
    // bank of units. Lengthwise projection alone classified it as blank.
    const glazedRun=(f.bayRun??0)>17.7 && (f.bayRun??0)>f.length*1.36;
    const side=slab && Math.abs(dot)>.88 && (dot>0 ? hi-a : a-lo)<1.8;
    const end=!glazedRun && side && f.length<=16.6 && f.length<=axis.length*.76;
    const short = f.length < 2.55;
    f.apartment = short ? APARTMENT.RETURN : end ? APARTMENT.END
      : f.nz < -.44 ? APARTMENT.REAR : APARTMENT.BAY;
    if (height < 12 || !f.clear || f.length < 4.5 || f.length > 23 || plan.front?.face === i) continue;
    if(side || f.length<=12.5 && f.length<=axis.length*.86){
      const s=Math.min(12,f.score)+(f.nz<-.44?2:0)+Math.min(8,f.length)*.3;
      if(s>smallScore){smallScore=s;small=i;}
    }
    if(glazedRun)continue;
    // 도로가 가까운 벽을 우선한다. 타워의 장변은 긴 창을 유지한다.
    if (!end && (f.length > 12.5 || f.length > axis.length * .86)) continue;
    const score = (end ? 14 : 0) + Math.min(6, f.score) + Math.min(9, f.length) - .2 * Math.abs(f.length - 10);
    if (score > best) { best = score; label = i; }
  }
  if (label >= 0) faces[label].apartment = APARTMENT.END;
  else if(small>=0){
    // Preserve a known dong on a narrow painted strip when the only
    // candidate for the old, tall label actually belongs to a window row.
    faces[small].sillNumber=true;
    return small;
  }
  return label;
}

// 인접 칸 전수 탐색은 한 번만. 점마다 같은 격자의 건물과 접근 가능한 길만 검사한다.
export class FrontageIndex {
  private roads = new Map<number, Road[]>();
  private walls = new Map<number, Outline[]>();
  constructor(chunks: { buildings: Outline[]; segs: Road[] }[], x0: number, z0: number, size: number,
    private field?: StreetField | null) {
    const overlap = (a: number, b: number, c: number, d: number) =>
      a <= x0 + size + 45 && c >= x0 - 45 && b <= z0 + size + 45 && d >= z0 - 45;
    for (const chunk of chunks) {
      for (const b of chunk.buildings) {
        const [x, z, X, Z] = b.bb;
        if (overlap(x, z, X, Z)) index(this.walls, b, x, z, X, Z);
      }
      for (const r of chunk.segs) {
        if ((!r.car && r.kind !== 'footway' && r.kind !== 'pedestrian') || r.kind.startsWith('motorway')) continue;
        const m = 22 + r.w / 2;
        const a = Math.min(r.ax, r.bx) - m, b = Math.min(r.az, r.bz) - m;
        const c = Math.max(r.ax, r.bx) + m, d = Math.max(r.az, r.bz) + m;
        if (overlap(a, b, c, d)) index(this.roads, r, a, b, c, d);
      }
    }
  }

  occupied(x: number, z: number) {
    const items = this.walls.get(bucket(x, z));
    if (items) for (const b of items) {
      if (x >= b.bb[0] && x <= b.bb[2] && z >= b.bb[1] && z <= b.bb[3] && inside(b.pts, x, z)) return true;
    }
    return false;
  }

  private score(f: BuildingFace, shops: Point[]) {
    const {x,z} = atFace(f, f.length / 2, 0);
    let road = 0;
    const list = this.roads.get(bucket(x, z));
    if (list) for (const r of list) {
      const dx = r.bx - r.ax, dz = r.bz - r.az, len = Math.hypot(dx, dz);
      if (len < 0.1) continue;
      const t = Math.min(1, Math.max(0, ((x - r.ax) * dx + (z - r.az) * dz) / (len * len)));
      const vx = r.ax + t * dx - x, vz = r.az + t * dz - z;
      const dist = Math.hypot(vx, vz), dot = (vx * f.nx + vz * f.nz) / Math.max(0.1, dist);
      const d = Math.max(0, dist - r.w / 2);
      if (dot < 0.42 || d > 22) continue;
      const parallel = Math.abs(f.ux * dx + f.uz * dz) / len;
      road = Math.max(road, (1 - d / 23) * dot * (2 + parallel * 3 + Math.min(2, r.w / 6)));
    }
    if (this.field) for (const d of [1.6, 4.5, 8.5]) {
      const v = sampleField(this.field, x + f.nx * d, z + f.nz * d);
      if (v < SW) { road += (v >= 0 ? 3 : 2) * (1 - d / 15); break; }
    }
    let poi = 0;
    for (const p of shops) {
      const dx = p.x - x, dz = p.z - z;
      const side = Math.max(0, Math.abs(dx * f.ux + dz * f.uz) - f.length / 2);
      poi = Math.max(poi, 4 / (1 + Math.hypot(side, dx * f.nx + dz * f.nz) * 0.3));
    }
    return road + poi + Math.min(1.8, f.length / 10);
  }

  plan(pts: number[], shops: Point[], eligible: boolean): Footprint {
    const n = pts.length / 2 - Number(pts[0] === pts.at(-2) && pts[1] === pts.at(-1));
    let signed = 0;
    for (let i = 0; i < n; i++) {
      const a = i * 2, b = ((i + 1) % n) * 2;
      signed += pts[a] * pts[b + 1] - pts[b] * pts[a + 1];
    }
    const faces: BuildingFace[] = [];
    let best = -1, primary = -1;
    for (let i = 0; i < n; i++) {
      let a = i * 2, b = ((i + 1) % n) * 2;
      if (signed < 0) [a, b] = [b, a];
      const x = pts[a], z = pts[a + 1], dx = pts[b] - x, dz = pts[b + 1] - z;
      const length = Math.hypot(dx, dz), ux = dx / (length || 1), uz = dz / (length || 1);
      const f = { x, z, ux, uz, nx: uz, nz: -ux, length, clear: length >= 3.2, score: 0 };
      faces.push(f);
      if (!f.clear) continue;
      for (const t of [0.5, 0.15, 0.85]) {
        const p = atFace(f, length * t, 0.85);
        if (this.occupied(p.x, p.z)) { f.clear = false; break; }
      }
      if (!f.clear) continue;
      const p = atFace(f, length * 0.5, 2.3);
      if (this.occupied(p.x, p.z)) continue;
      f.score = this.score(f, shops);
      if (f.score > best) { best = f.score; primary = i; }
    }
    // 한 POI를 맞은편이나 이웃 벽에 복제하지 않는다. 출입면이 불명확하면 무간판으로 둔다.
    const front = eligible && primary >= 0 && best > 1.85
      ? { face: primary, first: -1, count: 0, word: -1, indices:shops.map((_,i)=>i) } : null;
    let corner: Front | null = null;
    if (front && shops.length > 1) {
      const main = faces[primary];
      let second = -1;
      for (let i=0; i<faces.length; i++) {
        const f = faces[i];
        if (i===primary || f.score<3.1 || f.length<4 || main.nx*f.nx+main.nz*f.nz>.75) continue;
        if (second<0 || f.score>faces[second].score) second=i;
      }
      if (second>=0) {
        const other=faces[second];
        const distance=(f:BuildingFace,i:number)=>{
          const {x,z}=shops[i], dx=x-f.x,dz=z-f.z;
          const u=Math.min(f.length,Math.max(0,dx*f.ux+dz*f.uz));
          return Math.hypot(dx-u*f.ux,dz-u*f.uz);
        };
        const delta=(i:number)=>distance(other,i)-distance(main,i);
        const ids=[...front.indices].sort((a,b)=>delta(a)-delta(b));
        const cap=Math.min(ids.length-1,shopBays(other.length));
        const take=Math.min(cap,Math.max(ids.length-shopBays(main.length),ids.filter(i=>delta(i)<0).length));
        if(take>0) {
          corner={face:second,first:-1,count:0,word:-1,indices:ids.slice(0,take)};
          front.indices=ids.slice(take);
        }
      }
    }
    return { faces, area: Math.abs(signed) / 2, primary, front, corner, access:this };
  }
}

// 셰이더와 공유하는 1층 점포 칸 수와 간판 배치 규칙.
export function shopBays(length: number) { return Math.min(12, Math.max(1, Math.round(length / 5.2))); }
export function slotBay(n: number, total: number, k: number) {
  const step = Math.max(1, Math.floor(n / total));
  return Math.floor((n - 1 - (total - 1) * step) / 2) + step * k;
}
