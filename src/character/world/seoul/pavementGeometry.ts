// B2 stations are measured along the entire run, including hidden portions.
export type Interval = [number, number];
export function subtractPaint(visible: Interval[], exclusions: Interval[], phase = 0) {
  if (!exclusions.length) return visible;
  const cuts = [...exclusions].sort((a,b) => a[0]-b[0]);
  const result: Interval[] = [];
  let i = 0;
  for (const [start, end] of visible) {
    let p = start;
    while (i < cuts.length && cuts[i][1]+phase <= p) i++;
    for (let j = i; j < cuts.length && cuts[j][0]+phase < end; j++) {
      const [a,b] = cuts[j];
      if (p < a+phase) result.push([p, a+phase]);
      p = Math.max(p, b+phase);
      if (p >= end) break;
    }
    if (p < end) result.push([p, end]);
  }
  return result;
}

// The centroid used to assign a source polygon to a km tile need not lie on a
// particular stripe. Ownership changes only; the survey coordinates never move.
export function ownerCoord(value: number, tile: number, side: number) {
  return Math.max(tile * side, Math.min(value, (tile+1) * side - .001));
}

type Vertex = number[];
// Clip a convex piece to the same world-aligned triangles as chunkPlane.
// The three grid families are x, z and x+z. At the join evaluate the surface
// height, not the chord between two points that may be on different slopes.
export function drapeGround(poly: Vertex[], at: (x: number,z: number) => number,
  emit: (p: Vertex[]) => void, step = 5, axis = 0): void {
  for (; axis < 3; axis++) {
    let lo = Infinity, hi = -Infinity;
    for (const v of poly) {
      const q = axis === 0 ? v[0] : axis === 1 ? v[2] : v[0] + v[2];
      lo = Math.min(lo,q); hi = Math.max(hi,q);
    }
    const plane = (Math.floor((lo+.00001)/step)+1)*step;
    if (plane >= hi-.00001) continue;
    const lower: Vertex[] = [], upper: Vertex[] = [];
    let p = poly[poly.length-1];
    let d = (axis===0 ? p[0] : axis===1 ? p[2] : p[0]+p[2]) - plane;
    for (const v of poly) {
      const e = (axis===0 ? v[0] : axis===1 ? v[2] : v[0]+v[2]) - plane;
      if ((e < 0 && d > 0) || (e > 0 && d < 0)) {
        const t = d / (d-e);
        const x = p[0]+t*(v[0]-p[0]), z = p[2]+t*(v[2]-p[2]);
        const m = [x,at(x,z),z];
        lower.push(m); upper.push(m);
      }
      if (e <= 0) lower.push(v);
      if (e >= 0) upper.push(v);
      p = v; d = e;
    }
    drapeGround(lower,at,emit,step,axis+1);
    drapeGround(upper,at,emit,step,axis);
    return;
  }
  emit(poly);
}

export type RoadBox = { x:number; z:number; dx:number; dz:number; L:number; w:number };
/** Separating axes in plan. Includes the complete zebra leg, including its gaps. */
export function intersectsLeg(a: RoadBox, b: RoadBox) {
  const x = b.x-a.x, z = b.z-a.z;
  const c = Math.abs(a.dx*b.dx + a.dz*b.dz), s = Math.abs(a.dx*b.dz - a.dz*b.dx);
  return 2*Math.abs(x*a.dx + z*a.dz) < a.L + c*b.L + s*b.w &&
    2*Math.abs(x*a.dz - z*a.dx) < a.w + s*b.L + c*b.w &&
    2*Math.abs(x*b.dx + z*b.dz) < b.L + c*a.L + s*a.w &&
    2*Math.abs(x*b.dz - z*b.dx) < b.w + s*a.L + c*a.w;
}
