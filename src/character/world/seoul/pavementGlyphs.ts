import { ShapeUtils, Vector2 } from 'three';

// Metres in the B3 oriented frame. u increases along traffic, v to the driver's left.
// One outline per symbol. The head of a 537 turn spans 2.2 m *along* the road.
// 538 branches part-way up a single stem. Survey boxes include unpainted margins.
type Point = [number, number];
type Tri = number[];
const half = .075;
function sidePath(turn: boolean, through: boolean): Point[] {
  if (!turn) return [[0, half], [2.8, half]];
  const root = through ? .78 : 2.8;
  const top = through ? 1.5 : 3.9;
  const wing = through ? .9 : 1.1;
  const shoulder = through ? .51 : .55;
  const p: Point[] = [[0, half], [root, half]];
  // Quadratic inner and outer tangencies. No detached tip or second stem.
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    p.push([root + (top - .30 - root) * t * (2 - t), half + (shoulder - half) * t * t]);
  }
  p.push([top - wing, shoulder], [top, through ? 1.12 : 1.08],
    [top + wing, shoulder], [top + .30, shoulder]);
  const end = through ? 1.4 : 3.05;
  const v = through ? half : -half;
  for (let i = 1; i <= 8; i++) {
    const t = i / 8;
    p.push([top + .30 + (end - top - .30) * t * t, v + (shoulder - v) * (1 - t) ** 2]);
  }
  if (through) p.push([2.8, half]);
  return p;
}
function outline(kind: string): Point[] {
  if (kind === '5379') {
    const p: Point[] = [[0, -.5], [4.5, -.5]];
    for (let i = 1; i <= 16; i++) p.push([4.5 + .5 * Math.sin(Math.PI * i / 16), -.5 * Math.cos(Math.PI * i / 16)]);
    p.push([4.2, .5], [4.2, .725], [2, .425], [4.2, .125], [4.2, .35]);
    for (let i = 16; i >= 0; i--) p.push([4.5 + .35 * Math.sin(Math.PI * i / 16), -.35 * Math.cos(Math.PI * i / 16)]);
    p.push([0, -.35]);
    return p;
  }
  const through = !['5372', '5373', '5374'].includes(kind);
  const left = ['5372', '5374', '5381', '5383'].includes(kind);
  const right = ['5373', '5374', '5382', '5383'].includes(kind);
  const a = sidePath(left, through);
  const b = sidePath(right, through).map(([x,y]): Point => [x,-y]);
  if (!through) {
    if (!right) return [...a,[0,-half]];
    if (!left) return [...b,[0,half]];
    // Mirror only to the shared centre at the crown of the T.
    for (const pts of [a,b]) {
      while (pts.at(-1)![1] * pts[0][1] < 0) pts.pop();
      pts.push([3.62, 0]);
    }
    return a.concat(b.slice(0, -1).reverse());
  }
  return a.concat([[2.8,.3],[5,0],[2.8,-.3]], b.reverse());
}
const forms = new Map<string, { tris: Tri[]; width: number; mid: number }>();
function stencil(code: string) {
  let f = forms.get(code);
  if (f) return f;
  const path = outline(code);
  const vs = path.map(p => p[1]), lo = Math.min(...vs), hi = Math.max(...vs);
  const indices = ShapeUtils.triangulateShape(path.map(([x,y]) => new Vector2(x,y)), []);
  f = { width: hi - lo, mid: (hi + lo) / 2, tris: indices.map(t => t.flatMap(i => path[i])) };
  forms.set(code, f);
  return f;
}
export function pavementArrow(kind: string, length: number, width: number): Tri[] {
  const { tris, mid, width: span } = stencil(kind);
  const L = Math.max(2, Math.min(10.8, length));
  // Do not rotate 543 a second time. Its surveyed long axis is the merging diagonal.
  const scale = Math.min(1.16, Math.max(.86, width / span));
  return tris.map(t => t.map((v,i) => i%2 ? (v - mid) * scale : (v / 5 - .5) * L));
}
