import type { Interval } from './pavementGeometry';

export type Joint = [number | null, number | null, number | null];
type Glyph = number | null | [number, number] | [number, number, number];
export type PaintPatch = {
  n: [number, number, number];
  z: Record<number, 0 | [number, number]>;
  a: Record<number, Glyph>;
  c: Record<number, Interval[]>;
  e: Record<number, Joint>;
};
type Manifest = { v: 1; base:string; builtAt:string; tiles:Record<string,PaintPatch> };
type Index = { base?: string; builtAt:string };
type Mark = { x:number; z:number; a:number; L:number; W:number };

let pending: Promise<Manifest | null> | undefined;
export async function paintManifest(index: Index) {
  return pending ??= (async () => {
    try {
      const response = await fetch('/seoul-pavement/paint-v1.bin?v=' + encodeURIComponent(index.base ?? ''));
      if (!response.ok) throw Error(String(response.status));
      const bytes = await response.arrayBuffer();
      const packed = new Uint8Array(bytes,0,2);
      const raw = packed[0] === 31 && packed[1] === 139
        ? new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')))
        : new Response(bytes);
      const doc = await raw.json() as Manifest;
      if (doc.v !== 1 || doc.base !== index.base || doc.builtAt !== index.builtAt) throw Error('stale HD survey');
      return doc;
    } catch (e) {
      console.warn('[pavement] Original HD survey retained', e);
      return null;
    }
  })();
}
export function tilePaint(doc: Manifest | null, tile: {i:number;j:number;runs:unknown[];glyphs:unknown[];stripes:unknown[]}) {
  const q = doc?.tiles[tile.i+'_'+tile.j];
  if (!q || q.n[0] !== tile.runs.length || q.n[1] !== tile.glyphs.length || q.n[2] !== tile.stripes.length) return;
  return q;
}
export function stripePatch<T extends Mark>(s: T, p: PaintPatch['z'][number] | undefined): T | null {
  if (p === 0) return null;
  if (!p) return s;
  return {...s, x:s.x+Math.cos(s.a)*p[0], z:s.z+Math.sin(s.a)*p[0], L:p[1]};
}
export function glyphPatch<T extends Mark>(g:T, p: Glyph | undefined): T | null {
  if (p === null) return null;
  if (p === undefined) return g;
  if (typeof p === 'number') return {...g,a:p};
  if (p.length === 3) return {...g,a:p[0],x:g.x+p[1],z:g.z+p[2]};
  return {...g,x:g.x+Math.sin(g.a)*p[0],z:g.z-Math.cos(g.a)*p[0],W:p[1]};
}
